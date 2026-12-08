const router = require('express').Router();
const controller = require('../controller/sos/sosController');
const { optionalUserAuth } = require('../middleware/userAuth');

// POST   /api/sos                           — SOS signal iberme (REST fallback, socket ýok bolsa)
// Never refused for a missing/expired token — an emergency must get through. With a valid
// token userId comes from it; without one the alert is stored with userId null.
router.post('/', optionalUserAuth, (req, res, next) => {
    req.body.userId = req.user?.id ?? null;
    next();
}, controller.createSosAlert);

module.exports = router;
