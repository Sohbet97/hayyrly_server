// Intercity trips posted by drivers ("tomorrow Mary → Ashgabat") and clients' responses.
// There is no seat capacity and no booking: a client responds and the driver confirms or
// declines. A confirmed response becomes a normal intercity order, already assigned to
// that driver, so it runs like any other order (order:arrived … order:complete),
// with payment, commission, reviews and reports.
//
// Every function takes the logged-in user (req.user / socket.data.user) and throws
// ApiError (400/403/404/409) for anything it refuses.

const ApiError    = require('../exceptions/api-error');
const TripModel   = require('../models/Order/driverTripModel');
const OrderModel  = require('../models/Order/orderModel');
const smsService  = require('./smsService');
const { Taxi, User } = require('../db');

const TRIP_TYPES      = ['passengers', 'parcels'];
const PAYMENT_TYPES   = ['cash', 'balance'];
const SKEW_MS         = 60_000; // tolerate a phone clock a minute behind

// Which work direction a driver needs to post each trip type.
const DIRECTION_FOR_TRIP = { passengers: 'intercity_passengers', parcels: 'intercity_parcels' };
// The order a confirmed response becomes.
const ORDER_TYPE_FOR_TRIP = { passengers: 'ride', parcels: 'courier' };

function str(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
}
function num(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
}
function positiveInt(v) {
    const n = num(v);
    return Number.isInteger(n) && n > 0 ? n : null;
}

function emit(io, room, event, payload) {
    if (io) io.to(room).emit(event, payload);
}
function sms(promise, what) {
    promise?.catch?.((e) => console.error(`sms ${what}:`, e));
}

async function requireOwnTaxi(userId) {
    const taxi = await Taxi.findOne({ where: { user_id: userId }, raw: true });
    if (!taxi) throw ApiError.NotAllowed('Only drivers can do this');
    return taxi;
}

async function requireOwnTrip(userId, tripId) {
    const taxi = await requireOwnTaxi(userId);
    const trip = await TripModel.getTrip(tripId);
    if (!trip) throw ApiError.NotFound('Trip not found');
    if (Number(trip.taxi_id) !== Number(taxi.id)) throw ApiError.NotAllowed('Not your trip');
    return { taxi, trip };
}

async function requireResponseForDriver(userId, responseId) {
    const taxi = await requireOwnTaxi(userId);
    const response = await TripModel.getResponse(responseId);
    if (!response) throw ApiError.NotFound('Response not found');
    if (Number(response.trip_taxi_id) !== Number(taxi.id)) throw ApiError.NotAllowed('Not a response to your trip');
    return { taxi, response };
}

// ─── Driver: trips ────────────────────────────────────────────────────────────

async function postTrip(user, body = {}) {
    const taxi = await requireOwnTaxi(user.id);

    const tripType = body.tripType ?? 'passengers';
    if (!TRIP_TYPES.includes(tripType)) throw ApiError.BadRequest(`tripType must be one of: ${TRIP_TYPES.join(', ')}`);

    const directions = taxi.work_directions?.length ? taxi.work_directions : ['city_rides'];
    if (!directions.includes(DIRECTION_FOR_TRIP[tripType])) {
        throw ApiError.NotAllowed(`Add the ${DIRECTION_FOR_TRIP[tripType]} work direction to your profile to post ${tripType} trips`);
    }

    const originCityId      = positiveInt(body.originCityId);
    const destinationCityId = positiveInt(body.destinationCityId);
    if (!originCityId || !destinationCityId) throw ApiError.BadRequest('originCityId and destinationCityId are required');
    if (originCityId === destinationCityId) throw ApiError.BadRequest('originCityId and destinationCityId must differ');

    const departure = new Date(body.departureAt);
    if (!body.departureAt || Number.isNaN(departure.getTime())) throw ApiError.BadRequest('departureAt must be an ISO datetime');
    if (departure.getTime() < Date.now() - SKEW_MS) throw ApiError.BadRequest('departureAt must be in the future');

    const price = num(body.price);
    if (!(price >= 0)) throw ApiError.BadRequest('price is required and must be >= 0');

    const trip = await TripModel.createTrip({
        taxiId: taxi.id, tripType, originCityId, destinationCityId,
        departureAt: departure.toISOString(), price, note: str(body.note),
    });
    console.log(`🧭 Trip ${trip.id} posted by taxi ${taxi.id} | ${tripType} ${originCityId}→${destinationCityId} @ ${trip.departure_at}`);
    return trip;
}

async function myTrips(user, { includePast = false, limit, offset } = {}) {
    const taxi = await requireOwnTaxi(user.id);
    return TripModel.listTripsByTaxi(taxi.id, { includePast }, { limit, offset });
}

// Stop taking responses (e.g. the car is full). Pending responses are cancelled;
// confirmed orders go ahead.
async function closeTrip(io, user, tripId) {
    const { trip } = await requireOwnTrip(user.id, tripId);
    const changed = await TripModel.setTripStatus(trip.id, 'closed', ['open']);
    if (!changed) throw ApiError.Conflict(`Trip is already ${trip.status}`);

    const cancelled = await TripModel.closePendingResponses(trip.id, 'cancelled');
    for (const r of cancelled) {
        emit(io, `user:${r.user_id}`, 'trip:response:cancelled', { responseId: r.id, tripId: trip.id, reason: 'closed' });
    }
    return TripModel.getTrip(trip.id);
}

// Call the trip off. Pending responses are cancelled and confirmed orders that haven't
// started (still 'accepted') are cancelled by the driver. Refused once any confirmed
// order is under way.
async function cancelTrip(io, user, tripId) {
    const { taxi, trip } = await requireOwnTrip(user.id, tripId);
    if (trip.status === 'cancelled') throw ApiError.Conflict('Trip is already cancelled');

    const confirmed = await TripModel.confirmedResponses(trip.id);
    const orders = (await Promise.all(confirmed.map((r) => r.order_id && OrderModel.getOrderById(r.order_id)))).filter(Boolean);
    const started = orders.find((o) => !['accepted', 'completed', 'cancelled_by_user', 'cancelled_by_driver', 'rejected'].includes(o.status));
    if (started) throw ApiError.Conflict(`Order ${started.id} is already ${started.status}; finish or cancel it first`);

    const changed = await TripModel.setTripStatus(trip.id, 'cancelled', ['open', 'closed']);
    if (!changed) throw ApiError.Conflict('Trip changed meanwhile, try again');

    const pending = await TripModel.closePendingResponses(trip.id, 'cancelled');
    for (const r of pending) {
        emit(io, `user:${r.user_id}`, 'trip:response:cancelled', { responseId: r.id, tripId: trip.id, reason: 'trip_cancelled' });
    }

    for (const order of orders.filter((o) => o.status === 'accepted')) {
        const updated = await OrderModel.updateOrderStatus(order.id, 'cancelled_by_driver');
        emit(io, `order:${order.id}`, 'order:cancelled', {
            orderId: order.id, cancelledBy: 'driver', redispatched: false, order: updated,
        });
        sms(smsService.sendByUserId(order.user_id, 'Sürüji şäherara syýahaty ýatyrdy.'), 'trip cancelled');
    }

    console.log(`🧭 Trip ${trip.id} cancelled by taxi ${taxi.id}`);
    return TripModel.getTrip(trip.id);
}

// ─── Client: browse and respond ───────────────────────────────────────────────

async function respond(io, user, tripId, body = {}) {
    const trip = await TripModel.getTrip(tripId);
    if (!trip) throw ApiError.NotFound('Trip not found');
    if (trip.status !== 'open') throw ApiError.Conflict(`Trip is ${trip.status}`);
    if (new Date(trip.departure_at).getTime() <= Date.now()) throw ApiError.Conflict('Trip has already left');

    const me = await User.findByPk(user.id, { attributes: ['is_blocked'], raw: true });
    if (me?.is_blocked) throw ApiError.NotAllowed('Your account has been blocked from placing orders');

    const ownTaxi = await Taxi.findOne({ where: { user_id: user.id }, attributes: ['id'], raw: true });
    if (ownTaxi && Number(ownTaxi.id) === Number(trip.taxi_id)) throw ApiError.BadRequest('You cannot respond to your own trip');

    const pickupAddress = str(body.pickupAddress);
    const pickupLat = num(body.pickupLat);
    const pickupLng = num(body.pickupLng);
    if (!pickupAddress || !Number.isFinite(pickupLat) || !Number.isFinite(pickupLng)) {
        throw ApiError.BadRequest('pickupAddress, pickupLat, pickupLng are required');
    }
    const dropoffLat = num(body.dropoffLat);
    const dropoffLng = num(body.dropoffLng);
    if (Number.isNaN(dropoffLat) || Number.isNaN(dropoffLng)) throw ApiError.BadRequest('dropoffLat/dropoffLng must be numbers');

    const paymentType = body.paymentType ?? 'cash';
    if (!PAYMENT_TYPES.includes(paymentType)) throw ApiError.BadRequest(`paymentType must be one of: ${PAYMENT_TYPES.join(', ')}`);

    const input = {
        tripId: trip.id, userId: user.id,
        seatsCount: 1,
        pickupAddress, pickupLat, pickupLng,
        dropoffAddress: str(body.dropoffAddress), dropoffLat, dropoffLng,
        paymentType, note: str(body.note),
    };

    if (trip.trip_type === 'passengers') {
        if (body.seatsCount != null && body.seatsCount !== '') {
            const seats = positiveInt(body.seatsCount);
            if (!seats || seats > 50) throw ApiError.BadRequest('seatsCount must be an integer from 1 to 50');
            input.seatsCount = seats;
        }
    } else {
        input.receiverName      = str(body.receiverName);
        input.receiverPhone     = str(body.receiverPhone);
        input.parcelDescription = str(body.parcelDescription);
        if (!input.receiverPhone) throw ApiError.BadRequest('receiverPhone is required for parcels trips');
    }

    let response;
    try {
        response = await TripModel.createResponse(input);
    } catch (e) {
        if (e.original?.code === '23505' || e.parent?.code === '23505') {
            throw ApiError.Conflict('You have already responded to this trip');
        }
        throw e;
    }

    emit(io, `taxi:${trip.taxi_id}`, 'trip:response:new', { tripId: trip.id, response });
    sms(smsService.sendByTaxiId(trip.taxi_id, 'Şäherara syýahatyňyza täze ýüzlenme geldi.'), 'trip response');
    return response;
}

async function myResponses(user, { limit, offset } = {}) {
    return TripModel.listResponsesByUser(user.id, { limit, offset });
}

// Client takes back a response the driver hasn't answered yet. A confirmed response is
// an order: cancel it with order:cancel instead.
async function withdraw(io, user, responseId) {
    const response = await TripModel.getResponse(responseId);
    if (!response) throw ApiError.NotFound('Response not found');
    if (Number(response.user_id) !== user.id) throw ApiError.NotAllowed('Not your response');
    if (response.status === 'confirmed') throw ApiError.Conflict('Already confirmed — cancel the order instead');

    const updated = await TripModel.setResponseStatus(response.id, 'withdrawn', 'pending');
    if (!updated) throw ApiError.Conflict(`Response is already ${response.status}`);

    emit(io, `taxi:${response.trip_taxi_id}`, 'trip:response:withdrawn', { tripId: response.trip_id, responseId: response.id });
    return updated;
}

// ─── Driver: answer responses ─────────────────────────────────────────────────

async function confirm(io, user, responseId) {
    const { taxi, response } = await requireResponseForDriver(user.id, responseId);
    if (response.trip_status !== 'open') throw ApiError.Conflict(`Trip is ${response.trip_status}`);

    // Claim the response first: a double tap or a client withdrawing at the same moment
    // leaves exactly one outcome.
    const claimed = await TripModel.setResponseStatus(response.id, 'confirmed', 'pending');
    if (!claimed) throw ApiError.Conflict(`Response is already ${response.status}`);

    const isPassengers = response.trip_type === 'passengers';
    const seats = Number(response.seats_count) || 1;
    const price = Number(response.trip_price) || 0;

    let order;
    try {
        order = await OrderModel.createOrder({
            userId:            response.user_id,
            taxiId:            taxi.id, // created already assigned ('accepted')
            startAddress:      response.pickup_address,
            startLat:          response.pickup_lat,
            startLng:          response.pickup_lng,
            endAddress:        response.dropoff_address,
            endLat:            response.dropoff_lat,
            endLng:            response.dropoff_lng,
            distanceKm:        0,
            paymentType:       response.payment_type,
            basePrice:         isPassengers ? price * seats : price,
            source:            'app',
            orderType:         ORDER_TYPE_FOR_TRIP[response.trip_type],
            serviceScope:      'intercity',
            cityId:            response.origin_city_id,
            originCityId:      response.origin_city_id,
            destinationCityId: response.destination_city_id,
            scheduledAt:       response.departure_at,
            seatsCount:        isPassengers ? seats : null,
            receiverName:      response.receiver_name,
            receiverPhone:     response.receiver_phone,
            parcelDescription: response.parcel_description,
        });
    } catch (e) {
        await TripModel.setResponseStatus(response.id, 'pending', 'confirmed').catch(() => {});
        throw e;
    }

    const updated = await TripModel.setResponseStatus(response.id, 'confirmed', 'confirmed', { orderId: order.id });
    const full = await OrderModel.getOrderById(order.id);

    // The client follows the order from here with order:watch, like any accepted order.
    emit(io, `user:${response.user_id}`, 'trip:response:confirmed', {
        responseId: response.id, tripId: response.trip_id, orderId: order.id, order: full,
    });
    emit(io, 'admin:orders', 'order:new', full);
    sms(smsService.sendByUserId(response.user_id, `Sürüji şäherara ýüzlenmäňizi tassyklady. Sargyt #${order.id}`), 'trip confirmed');
    if (full?.tracking_code && full.receiver_phone) {
        try {
            smsService.send(full.receiver_phone, `Size ýük iberilýär. Yzarlaýyş kody: ${full.tracking_code}`);
        } catch (e) { console.error('sms receiver trip confirmed:', e); }
    }

    console.log(`🧭 Trip ${response.trip_id}: response ${response.id} confirmed → order ${order.id} (taxi ${taxi.id})`);
    return { response: updated, order: full };
}

async function decline(io, user, responseId) {
    const { response } = await requireResponseForDriver(user.id, responseId);
    const updated = await TripModel.setResponseStatus(response.id, 'declined', 'pending');
    if (!updated) throw ApiError.Conflict(`Response is already ${response.status}`);

    emit(io, `user:${response.user_id}`, 'trip:response:declined', { responseId: response.id, tripId: response.trip_id });
    return updated;
}

module.exports = {
    TRIP_TYPES,
    postTrip, myTrips, closeTrip, cancelTrip,
    respond, myResponses, withdraw,
    confirm, decline,
    listOpenTrips: TripModel.listOpenTrips,
};
