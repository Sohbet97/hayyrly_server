// Mobile app auth: the JWT that POST /api/users/verifyOtp returns ({ id, phone }, 30 days).
// Admin tokens (typ: 'admin', same secret) never pass here, and mobile tokens never pass
// adminAuth. Every REST helper here answers 401/403 as JSON itself.

const jwt = require('jsonwebtoken');
const { sequelize, User, Taxi } = require('../db');

// → { id } for a valid, unexpired mobile token whose user still exists; otherwise null.
async function verifyUserToken(token) {
    if (!token) return null;

    let payload;
    try {
        payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return null;
    }
    if (payload.typ === 'admin' || !payload.id) return null;

    const user = await User.findByPk(payload.id, { attributes: ['id', 'is_blocked'], raw: true });
    if (!user) return null;
    return { id: Number(user.id), isBlocked: !!user.is_blocked };
}

function bearer(header) {
    return header && header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
}

const unauthorized = (res) => res.status(401).json({ status: false, message: 'Login required: send Authorization: Bearer <token>' });
const forbidden    = (res, message = 'Not allowed') => res.status(403).json({ status: false, message });

// Requires a mobile token → req.user = { id, isBlocked }.
async function userAuth(req, res, next) {
    try {
        const user = await verifyUserToken(bearer(req.headers.authorization));
        if (!user) return unauthorized(res);
        req.user = user;
        next();
    } catch (e) {
        next(e);
    }
}

// Like userAuth, but never refuses: req.user is the token's user, or null.
// Only for SOS, which must get through even with an expired or missing token.
async function optionalUserAuth(req, res, next) {
    try {
        req.user = await verifyUserToken(bearer(req.headers.authorization));
        next();
    } catch (e) {
        req.user = null;
        next();
    }
}

// The caller's own taxi (drivers), or null. Cached on the request.
async function ownTaxi(req) {
    if (req._ownTaxi === undefined) {
        req._ownTaxi = await Taxi.findOne({ where: { user_id: req.user.id }, raw: true }) ?? null;
    }
    return req._ownTaxi;
}

// :param must be the caller's own user id.
const selfParam = (param) => (req, res, next) =>
    Number(req.params[param]) === req.user.id ? next() : forbidden(res, 'You can only access your own data');

// :param must be the id of the caller's own taxi.
const ownTaxiParam = (param) => async (req, res, next) => {
    try {
        const taxi = await ownTaxi(req);
        if (taxi && Number(taxi.id) === Number(req.params[param])) return next();
        return forbidden(res, 'You can only access your own taxi');
    } catch (e) { next(e); }
};

// Fills `field` in req.body / req.query with the caller's id. A different id sent by the
// app is refused rather than silently replaced, so a bug shows up instead of acting as
// someone else.
const asSelf = (field, where = 'body') => (req, res, next) => {
    const bag = req[where] ?? {};
    const sent = bag[field];
    if (sent !== undefined && sent !== null && sent !== '' && Number(sent) !== req.user.id) {
        return forbidden(res, `${field} must be your own user id`);
    }
    bag[field] = req.user.id;
    if (where === 'query') {
        // Express 5: req.query is a getter — pin the edited copy.
        Object.defineProperty(req, 'query', { value: bag, writable: true, configurable: true });
    }
    next();
};

// Order access. The client who placed it and the driver assigned to it are participants.
// With `openToDrivers`, any driver may also see an order nobody has taken yet ('created'),
// as order:new / the active list already show it to them.
async function orderAccess(userId, order, { openToDrivers = false } = {}) {
    if (!order) return null;
    if (Number(order.user_id) === Number(userId)) return 'client';
    const taxi = await Taxi.findOne({ where: { user_id: userId }, attributes: ['id'], raw: true });
    if (taxi && order.taxi_id != null && Number(order.taxi_id) === Number(taxi.id)) return 'driver';
    if (openToDrivers && taxi && order.status === 'created') return 'driver';
    return null;
}

// True when the two users have an order together (one the client, the other its driver).
async function sharesOrder(userA, userB) {
    const rows = await sequelize.query(
        `SELECT 1
         FROM app_data.taxi_orders o
         JOIN app_data.taxies t ON t.id = o.taxi_id
         WHERE (o.user_id = $1 AND t.user_id = $2) OR (o.user_id = $2 AND t.user_id = $1)
         LIMIT 1`,
        { bind: [userA, userB], type: sequelize.QueryTypes.SELECT }
    );
    return rows.length > 0;
}

module.exports = {
    verifyUserToken, bearer, userAuth, optionalUserAuth, ownTaxi, selfParam, ownTaxiParam, asSelf,
    orderAccess, sharesOrder, forbidden,
};
