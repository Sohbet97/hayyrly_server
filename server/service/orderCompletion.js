// Finishing an order — shared by the driver app (socket order:complete / order:delivered)
// and the admin board / REST (PATCH /api/orders/:id/status → completed). Whatever path
// completes it, the order gets the same total, payment row, commission, driver release,
// socket events and SMS, and it can only happen once.

const OrderModel   = require('../models/Order/orderModel');
const BalanceModel = require('../models/User/balanceModel');
const redisClient  = require('./redisClient');
const smsService   = require('./smsService');
const { Taxi, CityPricing } = require('../db');
const { isParcelOrder } = require('../config/orderTypes');

// Deducts the city's configured commission % from the driver's balance.
// Runs after the order is already completed — a balance/insufficient-funds failure
// must never undo the completion, so it is caught and logged.
//
// - paymentType 'balance' (client paid in-app): normal guarded debit — if the driver's
//   balance can't cover it, the deduction fails and is only logged.
// - anything else (cash paid straight to the driver): the platform still collects its
//   cut, so the debit is forced through even if it pushes the balance negative (debt).
async function deductCommission(taxiId, orderId, totalPrice, paymentType) {
    const taxi = await Taxi.findByPk(taxiId, { raw: true });
    if (!taxi?.user_id || !taxi?.city_id) return;

    const pricing = await CityPricing.findOne({ where: { city_id: taxi.city_id }, raw: true });
    const commissionPercent = pricing ? Number(pricing.commission_percent) : 0;
    if (!commissionPercent) return;

    const commissionAmount = parseFloat((totalPrice * commissionPercent / 100).toFixed(2));
    if (!commissionAmount) return;

    await BalanceModel.removeBalanceInUSer({
        userId: taxi.user_id,
        price: commissionAmount,
        sendedUserId: taxi.user_id,
        sendedName: 'Sistema',
        confirmedName: `Komissiýa — sargyt #${orderId}`,
    }, { allowNegative: paymentType !== 'balance' });
}

// Courier/cargo: SMS the parcel's receiver (no account needed) with status + tracking
// code. receiverPhone is required for courier, optional for cargo — no phone, no SMS.
function notifyReceiver(order, message, stage) {
    if (!order?.receiver_phone) return;
    try {
        smsService.send(order.receiver_phone, message);
    } catch (e) {
        console.error(`sms receiver ${stage} for order ${order.id}:`, e);
    }
}

// Completes `orderId`. Courier/cargo orders go through 'delivered' first.
// → { order, totalPrice } or null when the order isn't in progress any more
//   (already completed, cancelled, never assigned) — nothing is charged then.
// `io` may be null (no socket server): events are skipped, everything else still runs.
async function completeOrder(io, orderId, { totalPrice = null, source = 'driver' } = {}) {
    const current = await OrderModel.getOrderById(orderId);
    if (!current) return null;

    const delivered = isParcelOrder(current.order_type);
    const order = await OrderModel.completeOrder(orderId, { totalPrice, delivered });
    if (!order) return null;

    const total = Number(order.total_price);

    deductCommission(order.taxi_id, orderId, total, order.payment_type)
        .catch((e) => console.error(`commission deduction failed for order ${orderId}:`, e));

    await redisClient.hSet(`taxi:${order.taxi_id}:meta`, { status: 'free' })
        .catch((e) => console.error(`redis free taxi ${order.taxi_id}:`, e));

    if (io) {
        if (delivered) io.to(`order:${orderId}`).emit('order:delivered', { orderId, totalPrice: total, order });
        io.to(`order:${orderId}`).emit('order:completed', { orderId, totalPrice: total, order });
    }

    if (delivered) {
        smsService.sendByUserId(order.user_id, `Ýük gowşuryldy. Jemi: ${total} TMT`)
            .catch((e) => console.error('sms order:delivered:', e));
        notifyReceiver(order, `Ýük gowşuryldy. Yzarlaýyş kody: ${order.tracking_code}`, 'delivered');
    } else {
        smsService.sendByUserId(order.user_id, `Sargyt tamamlandy. Jemi: ${total} TMT`)
            .catch((e) => console.error('sms order:completed:', e));
    }

    console.log(`🏁 Order ${orderId} ${delivered ? 'delivered' : 'completed'} by ${source} | total ${total} TMT`);
    return { order, totalPrice: total };
}

module.exports = { completeOrder, deductCommission, notifyReceiver };
