const router = require('express').Router();
const errorMiddleware = require('../../../middleware/errorMiddleware');
const BalanceRequestController = require('../controllers/balanceRequestController');
const { BalanceRequest } = require('../../../db');
const { userAuth, asSelf, selfParam, ownTaxi, forbidden } = require('../../../middleware/userAuth');

// Mobile — a user submits/lists their own balance top-up requests and their chat thread.
// Needs the mobile token; a user only ever sees their own requests.
router.use(userAuth);

async function ownRequest(req, res, next) {
    try {
        const request = await BalanceRequest.findByPk(req.params.id, { attributes: ['id', 'user_id'], raw: true });
        if (!request) return res.status(404).json({ status: false, message: 'Balance request not found' });
        if (Number(request.user_id) !== req.user.id) return forbidden(res, 'Not your request');
        next();
    } catch (e) { next(e); }
}

// The sender comes from the token: 'user' with the user id, or 'taxi' with the caller's
// taxi id when the app sends senderType 'taxi' and the caller is a driver.
async function senderFromToken(req, res, next) {
    try {
        if (req.body.senderType === 'taxi') {
            const taxi = await ownTaxi(req);
            if (!taxi) return forbidden(res, "senderType 'taxi' needs a driver account");
            req.body.senderId = taxi.id;
        } else {
            req.body.senderType = 'user';
            req.body.senderId = req.user.id;
        }
        next();
    } catch (e) { next(e); }
}

router.post('/', asSelf('userId'), BalanceRequestController.submit);                              // POST /api/balance-requests
router.get('/user/:userId', selfParam('userId'), BalanceRequestController.listByUser);           // GET  /api/balance-requests/user/:userId
router.get('/:id/messages', ownRequest, BalanceRequestController.listMessages);                  // GET  /api/balance-requests/:id/messages
router.post('/:id/messages', ownRequest, senderFromToken, BalanceRequestController.postMessage); // POST /api/balance-requests/:id/messages

router.use(errorMiddleware);

module.exports = router;
