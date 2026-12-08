const router = require('express').Router();
const controller = require('../../controller/order/orderController');
const adminAuth = require('../../middleware/adminAuth');
const errorMiddleware = require('../../middleware/errorMiddleware');
const OrderModel = require('../../models/Order/orderModel');
const { userAuth, asSelf, selfParam, ownTaxiParam, ownTaxi, orderAccess, forbidden } = require('../../middleware/userAuth');

// Loads :id and lets through only the order's client and its assigned driver
// (with openToDrivers, also any driver while nobody has taken it yet).
// → req.order, req.orderRole ('client' | 'driver').
const orderParticipant = ({ openToDrivers = false } = {}) => async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ status: false, message: 'Invalid order id' });
        const order = await OrderModel.getOrderById(id);
        if (!order) return res.status(404).json({ status: false, message: 'Order not found' });
        const role = await orderAccess(req.user.id, order, { openToDrivers });
        if (!role) return forbidden(res, 'Not your order');
        req.order = order;
        req.orderRole = role;
        next();
    } catch (e) { next(e); }
};

// ?taxiId= on the active list must be the caller's own taxi.
async function ownTaxiQuery(req, res, next) {
    try {
        if (req.query.taxiId === undefined) return next();
        const taxi = await ownTaxi(req);
        if (taxi && Number(taxi.id) === Number(req.query.taxiId)) return next();
        return forbidden(res, 'taxiId must be your own taxi');
    } catch (e) { next(e); }
}

// Everything except the price needs the mobile token (Authorization: Bearer <verifyOtp token>):
// a user sees only their own orders, a driver only orders assigned to them.

// GET    /api/orders/price                  — baha hasaplamak (açyk)  ?distanceKm=&cityId=
//                                             &orderType=&serviceScope=&vehicleCategory=&originCityId=&destinationCityId=
router.get('/price', controller.getOrderPrice);

// POST   /api/orders                        — täze sargyt döretmek
router.post('/', userAuth, asSelf('userId'), controller.createOrder);

// GET    /api/orders/:id                    — sargyt maglumaty
router.get('/:id', userAuth, orderParticipant({ openToDrivers: true }), controller.getOrderById);

// PATCH  /api/orders/:id/status             — status üýtgetmek (accept, arrive, complete...)
//                                             Diňe admin paneli (Bearer admin token). Mobil programmalar
//                                             statusy socket arkaly üýtgedýär (order:accept, order:arrived…).
router.patch('/:id/status', adminAuth, controller.updateOrderStatus);

// GET    /api/orders/:id/logs               — status taryhы
router.get('/:id/logs', userAuth, orderParticipant(), controller.getOrderLogs);

// GET    /api/orders/:id/track              — ýol treký (GPS nokatlar)
router.get('/:id/track', userAuth, orderParticipant(), controller.getOrderTrack);

// GET    /api/orders/user/:userId           — ulanyjynyň sargytlary  ?status=&paymentType=&limit=&page=
router.get('/user/:userId', userAuth, selfParam('userId'), controller.getOrdersByUser);

// GET    /api/orders/taxi/:taxiId           — sürüjüniň sargytlary   ?status=&paymentType=&limit=&page=
router.get('/taxi/:taxiId', userAuth, ownTaxiParam('taxiId'), controller.getOrdersByTaxi);

// GET    /api/orders/city/:cityId/active    — şäherdäki açyk sargytlar ?taxiId=&limit=&page=
//                                             taxiId bar bolsa — diňe şol sürüjiniň ugurlary/ulagy boýunça;
//                                             ýok bolsa — diňe şäher içi taksi sargytlary
router.get('/city/:cityId/active', userAuth, ownTaxiQuery, controller.getActiveOrdersInCity);

// GET    /api/orders/:id/messages           — sargyt üçin çat taryhy   ?limit=&page=
router.get('/:id/messages', userAuth, orderParticipant(), controller.getOrderMessages);

// POST   /api/orders/:id/messages           — çat habary ibermek
router.post('/:id/messages', userAuth, orderParticipant(), controller.postOrderMessage);

// POST   /api/orders/:id/reviews            — sargyt üçin baha bermek
router.post('/:id/reviews', userAuth, orderParticipant(), controller.createReview);

// GET    /api/orders/taxi/:taxiId/reviews   — sürüjüniň baha-teswirleri ?limit=&page=
router.get('/taxi/:taxiId/reviews', userAuth, controller.getReviewsByTaxi);

// GET    /api/orders/user/:userId/reviews   — ulanyjynyň baha-teswirleri ?limit=&page=
router.get('/user/:userId/reviews', userAuth, controller.getReviewsByUser);

// Renders adminAuth's 401 as JSON (the user-auth helpers answer their own 401/403).
router.use(errorMiddleware);

module.exports = router;
