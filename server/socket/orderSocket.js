const OrderModel     = require('../models/Order/orderModel');
const MessageModel   = require('../models/Message/messageModel');
const redisClient    = require('../service/redisClient');
const smsService     = require('../service/smsService');
const { Taxi, CityPricing, User } = require('../db');
const { parseOrderInput } = require('../service/orderInput');
const { computePrice }    = require('../service/pricingService');
const { dispatchOrder }   = require('./dispatch');
const { isParcelOrder }   = require('../config/orderTypes');
const { completeOrder, notifyReceiver } = require('../service/orderCompletion');
const { orderAccess }     = require('../middleware/userAuth');
const { requireUser }     = require('./auth');

// Fallback when a taxi's city has no pricing_config row.
const DEFAULT_FREE_WAIT_MINUTES  = 3;
const DEFAULT_WAIT_PRICE_PER_MIN = 0.5; // TMT per minute after free period

const TERMINAL_STATUSES = ['completed', 'delivered', 'cancelled_by_user', 'cancelled_by_driver', 'rejected'];

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function err(socket, message) {
    socket.emit('order:error', { message });
}

// Driver events: the order must be assigned to the taxi this socket registered
// (taxi:register checks the taxi is the logged-in driver's). → order, or null after order:error.
async function loadAssignedOrder(socket, orderId, taxiId) {
    const order = await OrderModel.getOrderById(orderId);
    if (!order) { err(socket, 'Order not found'); return null; }
    if (Number(order.taxi_id) !== Number(taxiId)) { err(socket, 'Order is not assigned to this taxi'); return null; }
    return order;
}

// ─── HANDLERS ─────────────────────────────────────────────────────────────────

// Client creates order → dispatched to the drivers serving its type (socket/dispatch.js).
// Without orderType/serviceScope this is a city ride, exactly as before.
async function handleOrderCreate(io, socket, data) {
    const me = requireUser(socket, 'order:error');
    if (!me) return;

    // The client is the logged-in user. A different userId in the payload is refused.
    if (data?.userId != null && Number(data.userId) !== me.id) {
        return err(socket, 'userId must be your own user id');
    }
    const { value: input, error } = parseOrderInput({ ...data, userId: me.id }, { requireCityId: true });
    if (error) return err(socket, error);

    const user = await User.findByPk(input.userId, { raw: true });
    if (user?.is_blocked) {
        return err(socket, 'Your account has been blocked from placing orders');
    }

    // Client-sent basePrice is kept for compatibility; when absent the server prices it.
    if (input.basePrice == null) {
        input.basePrice = await computePrice({
            distanceKm:      input.distanceKm,
            cityId:          input.cityId,
            orderType:       input.orderType,
            serviceScope:    input.serviceScope,
            vehicleCategory: input.vehicleCategory,
        });
    }

    const order = await OrderModel.createOrder(input);

    // client joins order room to receive all further updates
    socket.join(`order:${order.id}`);

    // trackingCode: courier/cargo only (null for rides); also in order.tracking_code.
    socket.emit('order:created', { orderId: order.id, trackingCode: order.tracking_code ?? null, order });

    if (order.tracking_code) {
        notifyReceiver(order, `Size ýük iberilýär. Yzarlaýyş kody: ${order.tracking_code}`, 'created');
    }

    // start/end location on `order` are geography — pass the request coordinates.
    const room = dispatchOrder(io, order, input);

    // notify admin panel — separate room, full order row (server/socket/sosSocket.js: admin:register)
    io.to('admin:orders').emit('order:new', order);

    console.log(`📦 Order ${order.id} created | ${input.orderType}/${input.serviceScope} | user ${input.userId} | city ${input.cityId} | ${room ?? 'not pushed (scheduled)'}`);
}

// Driver accepts order
async function handleOrderAccept(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi. Send taxi:register first');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await OrderModel.getOrderById(orderId);
    if (!order)                   return err(socket, 'Order not found');
    if (order.status !== 'created') return err(socket, `Order already ${order.status}`);

    // Guarded update — if another driver accepted between the read above and here,
    // this returns null and the order stays theirs.
    const updated = await OrderModel.acceptOrder(orderId, taxiId);
    if (!updated) return err(socket, 'Order already taken by another driver');

    socket.join(`order:${orderId}`);
    socket.data.activeOrderId = orderId;

    await redisClient.hSet(`taxi:${taxiId}:meta`, { status: 'busy' });

    io.to(`order:${orderId}`).emit('order:accepted', { orderId, taxiId, order: updated });

    smsService.sendByUserId(order.user_id, `Sargydyňyz kabul edildi. Taksi ID: ${taxiId}`)
        .catch((e) => console.error('sms order:accepted:', e));

    console.log(`✅ Order ${orderId} accepted by taxi ${taxiId}`);
}

async function handleOrderArrived(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await loadAssignedOrder(socket, orderId, taxiId);
    if (!order) return;
    if (order.status !== 'accepted') return err(socket, `Order is ${order.status}, expected accepted`);

    const updated = await OrderModel.updateOrderStatus(orderId, 'arrived');

    io.to(`order:${orderId}`).emit('order:arrived', { orderId, order: updated });

    smsService.sendByUserId(updated.user_id, 'Taksiňyz geldi. Garaşýar.')
        .catch((e) => console.error('sms order:arrived:', e));

    console.log(`🚗 Taxi ${taxiId} arrived for order ${orderId}`);
}

// Waiting time since 'arrived', billed per the taxi's city pricing.
// Rides end the wait at 'on_way' (passenger boards); parcels at 'picked_up'.
async function computeWaiting(orderId, taxiId, endStatus) {
    const waitingSec = await OrderModel.getWaitingSeconds(orderId, endStatus);

    const taxi    = await Taxi.findByPk(taxiId, { raw: true });
    const pricing = taxi?.city_id ? await CityPricing.findOne({ where: { city_id: taxi.city_id }, raw: true }) : null;
    const freeWaitMinutes  = pricing ? Number(pricing.free_wait_min)  : DEFAULT_FREE_WAIT_MINUTES;
    const waitPricePerMin  = pricing ? Number(pricing.wait_price_min) : DEFAULT_WAIT_PRICE_PER_MIN;

    const billableMin  = Math.max(0, waitingSec / 60 - freeWaitMinutes);
    const waitingPrice = parseFloat((billableMin * waitPricePerMin).toFixed(2));
    return { waitingSec, waitingPrice };
}

// Loads the order and checks it belongs to this driver and is a courier/cargo order
// in the expected status. Returns the order, or null after emitting order:error.
async function loadParcelOrder(socket, orderId, taxiId, expectedStatus) {
    const order = await OrderModel.getOrderById(orderId);
    if (!order) { err(socket, 'Order not found'); return null; }
    if (!isParcelOrder(order.order_type)) { err(socket, 'Only courier and cargo orders have this step'); return null; }
    if (Number(order.taxi_id) !== Number(taxiId)) { err(socket, 'Order is not assigned to this taxi'); return null; }
    if (order.status !== expectedStatus) { err(socket, `Order is ${order.status}, expected ${expectedStatus}`); return null; }
    return order;
}

// Courier/cargo: driver took the parcel (after arrived, before on_way).
async function handleOrderPickedUp(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await loadParcelOrder(socket, orderId, taxiId, 'arrived');
    if (!order) return;

    const { waitingSec, waitingPrice } = await computeWaiting(orderId, taxiId, 'picked_up');
    const updated = await OrderModel.updateOrderStatus(orderId, 'picked_up', { waitingPrice });

    io.to(`order:${orderId}`).emit('order:picked_up', {
        orderId, waitingSeconds: waitingSec, waitingPrice, order: updated,
    });

    smsService.sendByUserId(order.user_id, `Sürüji ýüki aldy. Yzarlaýyş kody: ${order.tracking_code}`)
        .catch((e) => console.error('sms order:picked_up:', e));
    notifyReceiver(order, `Size iberilen ýük ýolda. Yzarlaýyş kody: ${order.tracking_code}`, 'picked_up');

    console.log(`📦 Order ${orderId} picked_up | wait ${waitingSec}s → ${waitingPrice} TMT`);
}

// Ride: passenger boarded → calculate waiting price.
// Courier/cargo: parcel already picked up → just move on (waiting was billed at picked_up).
async function handleOrderOnWay(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await loadAssignedOrder(socket, orderId, taxiId);
    if (!order) return;

    if (isParcelOrder(order.order_type)) {
        if (order.status !== 'picked_up') return err(socket, 'Send order:picked_up before order:on_way for courier and cargo orders');

        const updated = await OrderModel.updateOrderStatus(orderId, 'on_way');
        io.to(`order:${orderId}`).emit('order:on_way', {
            orderId, waitingSeconds: 0, waitingPrice: Number(order.waiting_price) || 0, order: updated,
        });
        console.log(`🛣️  Order ${orderId} on_way (parcel)`);
        return;
    }

    if (!['accepted', 'arrived'].includes(order.status)) return err(socket, `Order is ${order.status}`);

    const { waitingSec, waitingPrice } = await computeWaiting(orderId, taxiId, 'on_way');

    const updated = await OrderModel.updateOrderStatus(orderId, 'on_way', { waitingPrice });

    io.to(`order:${orderId}`).emit('order:on_way', {
        orderId, waitingSeconds: waitingSec, waitingPrice, order: updated,
    });

    smsService.sendByUserId(updated.user_id, `Ýola düşdüňiz. Garaşma bahasy: ${waitingPrice} TMT`)
        .catch((e) => console.error('sms order:on_way:', e));

    console.log(`🛣️  Order ${orderId} on_way | wait ${waitingSec}s → ${waitingPrice} TMT`);
}

// Driver marks trip as complete. Rides only: courier and cargo orders end with
// order:delivered. Total, payment, commission and events: service/orderCompletion.js.
async function handleOrderComplete(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await OrderModel.getOrderById(orderId);
    if (!order) return err(socket, 'Order not found');
    if (Number(order.taxi_id) !== Number(taxiId)) return err(socket, 'Order is not assigned to this taxi');
    if (isParcelOrder(order.order_type)) {
        return err(socket, 'Use order:delivered to finish courier and cargo orders');
    }

    const done = await completeOrder(io, orderId, { source: `taxi ${taxiId}` });
    if (!done) return err(socket, `Order already ${(await OrderModel.getOrderById(orderId))?.status ?? 'finished'}`);

    socket.data.activeOrderId = null;
}

// Courier/cargo: parcel handed over. The order is logged 'delivered', then completed
// (payment, commission and reviews all key off 'completed'); clients get
// order:delivered, then order:completed.
async function handleOrderDelivered(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId } = data ?? {};

    if (!taxiId)  return err(socket, 'Not registered as taxi');
    if (!orderId) return err(socket, 'orderId is required');

    const order = await loadParcelOrder(socket, orderId, taxiId, 'on_way');
    if (!order) return;

    const done = await completeOrder(io, orderId, { source: `taxi ${taxiId}` });
    if (!done) return err(socket, 'Order already finished');

    socket.data.activeOrderId = null;
}

// User or driver cancels order
async function handleOrderCancel(io, socket, data) {
    const taxiId = socket.data.taxiId;
    const { orderId, cityId } = data ?? {};

    if (!orderId) return err(socket, 'orderId is required');

    const order = await OrderModel.getOrderById(orderId);
    if (!order) return err(socket, 'Order not found');
    if (TERMINAL_STATUSES.includes(order.status)) return err(socket, `Order already ${order.status}`);

    // A registered driver cancelling an order assigned to them → driver cancel.
    if (taxiId && Number(order.taxi_id) === Number(taxiId)) return cancelByDriver(io, socket, order, taxiId, cityId);

    // Otherwise only the client who placed the order can cancel it.
    const me = requireUser(socket, 'order:error');
    if (!me) return;
    if (Number(order.user_id) !== me.id) return err(socket, 'Not your order');

    const updated = await OrderModel.updateOrderStatus(orderId, 'cancelled_by_user');

    // notify driver that passenger cancelled (if order was already accepted)
    if (order.taxi_id) {
        await redisClient.hSet(`taxi:${order.taxi_id}:meta`, { status: 'free' });
        smsService.sendByTaxiId(order.taxi_id, 'Müşderi sargydy ýatyrdy.')
            .catch((e) => console.error('sms order:cancelled by user:', e));
    }

    io.to(`order:${orderId}`).emit('order:cancelled', {
        orderId, cancelledBy: 'user', redispatched: false, order: updated,
    });

    console.log(`❌ Order ${orderId} cancelled_by_user`);
}

// Driver cancels.
//  - Before pickup (accepted / arrived): the order goes back to 'created' with no
//    taxi and is dispatched again, so another driver can accept it. The client gets
//    order:cancelled with redispatched: true and keeps waiting.
//  - After pickup (picked_up / on_way): passenger is in the car or parcel is on
//    board — no re-dispatch, the order ends as cancelled_by_driver.
async function cancelByDriver(io, socket, order, taxiId, cityId) {
    const orderId = order.id;
    if (Number(order.taxi_id) !== Number(taxiId)) return err(socket, 'Order is not assigned to this taxi');

    let updated;
    let redispatched = false;

    if (OrderModel.RETURNABLE_STATUSES.includes(order.status)) {
        updated = await OrderModel.returnOrderToSearch(orderId, taxiId);
        if (!updated) return err(socket, 'Order changed meanwhile, try again');
        redispatched = true;
    } else {
        updated = await OrderModel.updateOrderStatus(orderId, 'cancelled_by_driver');
    }

    await redisClient.hSet(`taxi:${taxiId}:meta`, { status: 'free' });
    socket.data.activeOrderId = null;

    // Tell the room first (this driver included), then drop the driver from it.
    io.to(`order:${orderId}`).emit('order:cancelled', {
        orderId, cancelledBy: 'driver', redispatched, order: updated,
    });
    socket.leave(`order:${orderId}`);

    if (redispatched) {
        // getOrderById carries lat/lng. Orders created before migration 017 have no
        // city_id — fall back to the cityId the driver sent. Scheduled intercity
        // orders are not pushed; they reappear in GET /api/intercity/trips.
        // The driver who cancelled doesn't get it offered back.
        dispatchOrder(io, { ...order, ...updated, city_id: order.city_id ?? cityId ?? null },
            undefined, { exceptRoom: `taxi:${taxiId}` });

        smsService.sendByUserId(order.user_id, 'Sürüji sargydy ýatyrdy. Täze taksi gözlenýär.')
            .catch((e) => console.error('sms order:cancelled by driver:', e));
    } else {
        smsService.sendByUserId(order.user_id, 'Sürüji sargydy ýatyrdy.')
            .catch((e) => console.error('sms order:cancelled by driver:', e));
    }

    console.log(`❌ Order ${orderId} cancelled by driver ${taxiId}${redispatched ? ' → back to search' : ''}`);
}

// Driver sends GPS track point during ride → save + forward to passenger
async function handleOrderTrack(io, socket, data) {
    const { orderId, lat, lng } = data ?? {};
    const taxiId = socket.data.taxiId;

    if (!orderId || lat == null || lng == null) {
        return err(socket, 'orderId, lat, lng are required');
    }
    if (!taxiId) return err(socket, 'Not registered as taxi');

    // Points arrive every few seconds: check the assignment once per order, then cache.
    socket.data.trackedOrders ??= new Set();
    if (!socket.data.trackedOrders.has(String(orderId))) {
        if (!await loadAssignedOrder(socket, orderId, taxiId)) return;
        socket.data.trackedOrders.add(String(orderId));
    }

    await OrderModel.addTrackPoint(orderId, lat, lng);

    io.to(`order:${orderId}`).emit('order:track', {
        orderId, lat, lng, taxiId,
    });
}

// Client/driver sends a chat message tied to an order → persist + broadcast to the order room.
// Order chat is driver↔client only — admin talks to the user via the separate support chat
// (server/socket/supportSocket.js), never inside an order's thread.
// The sender comes from the token (senderType/senderId in the payload are ignored):
// the order's client → 'client' + user id, its assigned driver → 'driver' + taxi id.
async function handleChatSend(io, socket, data) {
    const me = requireUser(socket, 'order:error');
    if (!me) return;

    const { orderId, body } = data ?? {};
    if (!orderId || !body) {
        return err(socket, 'orderId, body are required');
    }

    const order = await OrderModel.getOrderById(orderId);
    if (!order) return err(socket, 'Order not found');
    const senderType = await orderAccess(me.id, order);
    if (!senderType) return err(socket, 'Not your order');
    const senderId = senderType === 'client' ? me.id : order.taxi_id;

    const message = await MessageModel.addMessage({ orderId, senderType, senderId, body });

    io.to(`order:${orderId}`).emit('chat:message', message);
}

// Passenger/observer joins order room to receive live updates
// Only the order's client and its assigned driver can watch it.
async function handleOrderWatch(io, socket, data) {
    const me = requireUser(socket, 'order:error');
    if (!me) return;

    const { orderId } = data ?? {};
    if (!orderId) return;

    const order = await OrderModel.getOrderById(orderId);
    if (!order) return err(socket, 'Order not found');
    if (!await orderAccess(me.id, order)) return err(socket, 'Not your order');

    socket.join(`order:${orderId}`);
    console.log(`👁 ${socket.id} watching order ${orderId}`);
}

// ─── INIT ─────────────────────────────────────────────────────────────────────

function initOrderSocket(io, socket) {
    const wrap = (name, fn) => socket.on(name, async (data) => {
        try { await fn(io, socket, data); }
        catch (e) {
            console.error(`${name} error:`, e);
            socket.emit('order:error', { message: 'Internal server error' });
        }
    });

    wrap('order:create',   handleOrderCreate);
    wrap('order:accept',   handleOrderAccept);
    wrap('order:arrived',  handleOrderArrived);
    wrap('order:picked_up', handleOrderPickedUp);
    wrap('order:on_way',   handleOrderOnWay);
    wrap('order:complete', handleOrderComplete);
    wrap('order:delivered', handleOrderDelivered);
    wrap('order:cancel',   handleOrderCancel);
    wrap('order:track',    handleOrderTrack);
    wrap('chat:send',      handleChatSend);

    wrap('order:watch',    handleOrderWatch);
}

module.exports = { initOrderSocket };
