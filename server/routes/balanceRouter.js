const router = require('express').Router();
const controller = require('../controller/user/balanceController');
const adminAuth = require('../middleware/adminAuth');
const errorMiddleware = require('../middleware/errorMiddleware');
const { userAuth, selfParam } = require('../middleware/userAuth');

// Crediting / debiting is never done by an app: top-ups go through /api/balance-requests
// (an operator confirms) and commission is taken by the server.
router.post('/:id/add', adminAuth, controller.addBalanceInUSer);
router.post('/:id/remove', adminAuth, controller.removeBalanceInUser);

router.get('/:id/log', userAuth, selfParam('id'), controller.getLogByUser);
router.get('/:id', userAuth, selfParam('id'), controller.getBalanceInUserId);

router.use(errorMiddleware);

module.exports = router;
