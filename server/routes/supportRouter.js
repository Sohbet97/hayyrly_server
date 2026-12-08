const router = require('express').Router();
const controller = require('../controller/support/supportController');
const { userAuth, asSelf, selfParam } = require('../middleware/userAuth');

router.use(userAuth);

// POST   /api/support/messages              — ulanyjy admin-e habar iberýär
router.post('/messages', asSelf('userId'), controller.postMessage);

// GET    /api/support/user/:userId/messages — ulanyjynyň admin bilen ýazyşmasy ?limit=&page=
router.get('/user/:userId/messages', selfParam('userId'), controller.getMessages);

module.exports = router;
