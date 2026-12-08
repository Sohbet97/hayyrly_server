const router = require('express').Router();
const controller = require('../../controller/constants/markaController');
const adminAuth = require('../../middleware/adminAuth');
const requireRole = require('../../middleware/requireRole');
const errorMiddleware = require('../../middleware/errorMiddleware');
const uploadFactory = require('../../middleware/uploadFactory');

const imageUpload = uploadFactory({
    baseFolder: 'models',
    fieldName: 'image',
    maxCount: 1
});

// Reading is public (reference data); changing it is admin-only.
const admin = [adminAuth, requireRole('admin')];

// marka
router.get('/', controller.getAllMarkaAndMode);
router.post('/createMarka', ...admin, ...imageUpload, controller.createNewMarka);
router.put('/:id', ...admin, controller.updateMarka);
router.delete('/:id', ...admin, controller.deleteMarka);

// models
router.get('/model/', controller.getAllModes);
router.post('/createNewModel', ...admin, controller.createNewMode);
router.put('/model/:id', ...admin, controller.updateModel);
router.delete('/model/:id', ...admin, controller.deleteModel);

router.use(errorMiddleware);

module.exports = router;
