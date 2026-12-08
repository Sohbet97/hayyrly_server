const router = require('express').Router();
const controller = require('../../controller/order/parcelController');

// GET    /api/parcels/:trackingCode         — ýük ýagdaýy (auth ýok, şahsy maglumat ýok)
router.get('/:trackingCode', controller.getParcelByTrackingCode);

module.exports = router;
