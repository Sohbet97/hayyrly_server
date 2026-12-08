const router = require('express').Router();
const controller = require('../../controller/order/intercityController');
const trips = require('../../controller/order/driverTripController');
const errorMiddleware = require('../../middleware/errorMiddleware');
const { userAuth } = require('../../middleware/userAuth');

// Everything here needs the mobile token.
router.use(userAuth);

// GET    /api/intercity/trips                         — müşderileriň meýilleşdirilen şäherara sargytlary
//                                                      ?originCityId=&destinationCityId=&date=&orderType=&limit=&page=
router.get('/trips', controller.getTrips);

// ── Sürüjileriň yglan eden syýahatlary (driver-posted trips) ─────────────────
// GET    /api/intercity/driver-trips                  — açyk syýahatlar  ?originCityId=&destinationCityId=&date=&tripType=&limit=&page=
router.get('/driver-trips', trips.list);
// POST   /api/intercity/driver-trips                  — sürüji syýahat yglan edýär
router.post('/driver-trips', trips.create);
// GET    /api/intercity/driver-trips/mine             — sürüjiniň öz syýahatlary + ýüzlenmeler  ?includePast=true
router.get('/driver-trips/mine', trips.mine);
// GET    /api/intercity/driver-trips/responses/mine   — müşderiniň ýüzlenmeleri
router.get('/driver-trips/responses/mine', trips.myResponses);
// DELETE /api/intercity/driver-trips/responses/:responseId          — müşderi ýüzlenmesini yzyna alýar
router.delete('/driver-trips/responses/:responseId', trips.withdraw);
// POST   /api/intercity/driver-trips/responses/:responseId/confirm  — sürüji tassyklaýar → sargyt
router.post('/driver-trips/responses/:responseId/confirm', trips.confirm);
// POST   /api/intercity/driver-trips/responses/:responseId/decline  — sürüji ret edýär
router.post('/driver-trips/responses/:responseId/decline', trips.decline);
// POST   /api/intercity/driver-trips/:id/responses    — müşderi ýüzlenýär
router.post('/driver-trips/:id/responses', trips.respond);
// POST   /api/intercity/driver-trips/:id/close        — täze ýüzlenme kabul etmeli däl (doldy)
router.post('/driver-trips/:id/close', trips.close);
// POST   /api/intercity/driver-trips/:id/cancel       — syýahaty ýatyrmak
router.post('/driver-trips/:id/cancel', trips.cancel);

router.use(errorMiddleware);

module.exports = router;
