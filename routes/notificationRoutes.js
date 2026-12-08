const express = require('express');
const c = require('../controllers/notificationController');
const { optionalAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.get('/', c.getNotifications);
router.post('/device-token', optionalAuth, validateBody('deviceToken'), c.registerDeviceToken);

module.exports = router;
