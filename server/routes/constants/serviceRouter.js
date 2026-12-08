const router = require('express').Router();
const controller = require('../../controller/constants/serviceController');
const adminAuth = require('../../middleware/adminAuth');
const requireRole = require('../../middleware/requireRole');
const errorMiddleware = require('../../middleware/errorMiddleware');

// Reading is public (reference data); changing it is admin-only.
router.get('/', controller.getAllServices);
router.post('/', adminAuth, requireRole('admin'), controller.createService);
router.put('/:id', adminAuth, requireRole('admin'), controller.updateService);
router.delete('/:id', adminAuth, requireRole('admin'), controller.deleteService);

router.use(errorMiddleware);

module.exports = router;
