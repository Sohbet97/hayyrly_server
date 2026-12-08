const router = require('express').Router();
const controller = require('../controller/user/userController');
const authController = require('../controller/user/authController');
const adminAuth = require('../middleware/adminAuth');
const errorMiddleware = require('../middleware/errorMiddleware');
const { userAuth, selfParam, sharesOrder, forbidden } = require('../middleware/userAuth');
const uploadFactory = require('../middleware/uploadFactory');

const avatarUpload = uploadFactory({ baseFolder: 'avatars', fieldName: 'avatar', maxCount: 1 });

// A user's profile: themselves, or someone they have an order with (client ↔ driver).
async function selfOrOrderPartner(req, res, next) {
    try {
        const id = Number(req.params.id);
        if (id === req.user.id || await sharesOrder(req.user.id, id)) return next();
        return forbidden(res, 'You can only view your own profile or your order partner');
    } catch (e) { next(e); }
}

// Users are created by verifyOtp; this is for the admin side only.
router.post('/createNew', adminAuth, controller.createNewUser);

router.get('/:id', userAuth, selfOrOrderPartner, controller.getUserById);
router.delete('/:id', userAuth, selfParam('id'), controller.deleteUserData);
router.put('/:id', userAuth, selfParam('id'), ...avatarUpload, controller.updateuserData);

// otp — public
router.post('/sendCode', authController.generateAdnSendOtp);
router.post('/verifyOtp', authController.verificationOtp);

router.use(errorMiddleware);

module.exports = router;
