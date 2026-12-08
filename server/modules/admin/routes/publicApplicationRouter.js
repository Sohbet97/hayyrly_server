const router = require('express').Router();
const errorMiddleware = require('../../../middleware/errorMiddleware');
const ApplicationController = require('../controllers/applicationController');
const { userAuth, asSelf } = require('../../../middleware/userAuth');

// Mobile — a logged-in user applies to become a driver. POST /api/driver-applications
// userId comes from the token.
router.post('/', userAuth, asSelf('userId'), ApplicationController.submit);

router.use(errorMiddleware);

module.exports = router;
