const router = require('express').Router();
const controller = require('../controller/addressController');
const { userAuth, asSelf } = require('../middleware/userAuth');

// Saved addresses belong to the logged-in user: userId always comes from the token.
router.use(userAuth);

router.post('/create', asSelf('userId'), controller.createNewAddress);
router.get('/', asSelf('userId', 'query'), controller.getAddress);
router.put('/:id', asSelf('userId'), controller.updateAddress);
router.delete('/:id', controller.deleteAddress);

module.exports = router;
