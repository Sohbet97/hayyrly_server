// order:new routing. Drivers join one room per work direction they serve (and per
// vehicle category for cargo) in their city; an order is emitted to exactly one room.
// This replaces the old city-wide `taxis:city:{cityId}` broadcast.
//
//   ride/city            → dispatch:{city}:city_rides
//   courier/city         → dispatch:{city}:city_courier
//   ride/intercity       → dispatch:{originCity}:intercity_passengers
//   courier/intercity    → dispatch:{originCity}:intercity_parcels
//   cargo/city           → dispatch:{city}:cargo:city:{vehicleCategory}
//   cargo/intercity      → dispatch:{originCity}:cargo:intercity:{vehicleCategory}
//                          (joined only by drivers with intercity_parcels + that vehicle)
//
// Scheduled intercity orders (scheduled_at set) are not pushed: drivers find them
// through GET /api/intercity/trips.

const { directionFor, DEFAULT_WORK_DIRECTIONS } = require('../config/orderTypes');

function taxiRooms({ cityId, workDirections, vehicleCategory }) {
    const directions = workDirections?.length ? workDirections : DEFAULT_WORK_DIRECTIONS;
    const rooms = directions.map((d) => `dispatch:${cityId}:${d}`);
    if (vehicleCategory) {
        rooms.push(`dispatch:${cityId}:cargo:city:${vehicleCategory}`);
        if (directions.includes('intercity_parcels')) {
            rooms.push(`dispatch:${cityId}:cargo:intercity:${vehicleCategory}`);
        }
    }
    return rooms;
}

// The same matching as taxiRooms/orderRoom, as `orderType:serviceScope:vehicleCategory`
// keys (category '' for non-cargo) — for SQL lists that must show a driver only the
// orders order:new would have sent them (GET /api/orders/city/:cityId/active).
const DIRECTION_KEYS = {
    city_rides:           'ride:city:',
    city_courier:         'courier:city:',
    intercity_passengers: 'ride:intercity:',
    intercity_parcels:    'courier:intercity:',
};

function orderKeysForDriver({ workDirections, vehicleCategory }) {
    const directions = workDirections?.length ? workDirections : DEFAULT_WORK_DIRECTIONS;
    const keys = directions.map((d) => DIRECTION_KEYS[d]).filter(Boolean);
    if (vehicleCategory) {
        keys.push(`cargo:city:${vehicleCategory}`);
        if (directions.includes('intercity_parcels')) keys.push(`cargo:intercity:${vehicleCategory}`);
    }
    return keys;
}

// `order` is a taxi_orders row (snake_case). Returns null when the order must not be pushed.
function orderRoom(order) {
    const orderType    = order.order_type    ?? 'ride';
    const serviceScope = order.service_scope ?? 'city';
    const cityId       = serviceScope === 'intercity' ? (order.origin_city_id ?? order.city_id) : order.city_id;

    if (!cityId) return null;
    if (serviceScope === 'intercity' && order.scheduled_at) return null;

    if (orderType === 'cargo') {
        if (!order.vehicle_category) return null;
        return `dispatch:${cityId}:cargo:${serviceScope}:${order.vehicle_category}`;
    }
    return `dispatch:${cityId}:${directionFor(orderType, serviceScope)}`;
}

// What drivers see before accepting. Receiver name/phone are withheld until a driver
// accepts (order:accepted carries the full row to the order room).
// `coords` overrides lat/lng: a fresh INSERT … RETURNING * row has geography columns only.
function orderNewPayload(order, coords = {}) {
    const n = (v) => (v === undefined || v === null ? null : Number(v));
    return {
        orderId:      order.id,
        userId:       order.user_id,
        startAddress: order.start_address,
        endAddress:   order.end_address ?? null,
        startLat:     n(coords.startLat ?? order.start_lat),
        startLng:     n(coords.startLng ?? order.start_lng),
        endLat:       n(coords.endLat   ?? order.end_lat),
        endLng:       n(coords.endLng   ?? order.end_lng),
        distanceKm:   n(order.distance_km) ?? 0,
        paymentType:  order.payment_type,
        basePrice:    n(order.base_price) ?? 0,
        orderType:         order.order_type ?? 'ride',
        serviceScope:      order.service_scope ?? 'city',
        cityId:            order.city_id ?? null,
        originCityId:      order.origin_city_id ?? null,
        destinationCityId: order.destination_city_id ?? null,
        scheduledAt:       order.scheduled_at ?? null,
        seatsCount:        order.seats_count ?? null,
        parcelDescription: order.parcel_description ?? null,
        weightKg:          n(order.weight_kg),
        volumeM3:          n(order.volume_m3),
        vehicleCategory:   order.vehicle_category ?? null,
    };
}

// Emits order:new to the drivers who serve this order. Returns the room, or null if
// the order is not pushed (scheduled intercity, or no dispatch city known).
// `exceptRoom` skips sockets in that room (e.g. `taxi:{id}` of a driver who just cancelled).
function dispatchOrder(io, order, coords, { exceptRoom } = {}) {
    const room = orderRoom(order);
    if (!room) return null;
    let target = io.to(room);
    if (exceptRoom) target = target.except(exceptRoom);
    target.emit('order:new', orderNewPayload(order, coords));
    return room;
}

module.exports = { taxiRooms, orderKeysForDriver, orderRoom, orderNewPayload, dispatchOrder };
