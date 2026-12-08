const router = require('express').Router();
const controller = require('../../controller/taksi/taksiController');
const uploadFactory = require('../../middleware/uploadFactory');
const { userAuth, ownTaxiParam, asSelf } = require('../../middleware/userAuth');

const avatarUpload = uploadFactory({
    baseFolder: 'taksi',
    fields: [
        { name: 'avatar', maxCount: 1 },
        { name: 'carImage', maxCount: 1 },
    ],
});

// Every route needs the mobile token. Profiles are readable by any logged-in user
// (clients see their driver); only the owner can change or delete one.
router.use(userAuth);

// multipart: the body exists only after the upload middleware, so asSelf runs after it.
router.post('/createNew', ...avatarUpload, asSelf('userId'), controller.createNewTaksi);
router.get('/nearby', controller.getNearbyTaxis);
router.get('/user/:userId', controller.getTaksiByUserId);
router.get('/:id', controller.getTaksiById);
router.put('/:id', ownTaxiParam('id'), ...avatarUpload, controller.updateTaksi);
router.delete('/:id', ownTaxiParam('id'), controller.deleteTaksi);

module.exports = router;
