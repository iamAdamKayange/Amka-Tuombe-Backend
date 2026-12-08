const express = require('express');
const c = require('../controllers/prayerController');
const { auth, optionalAuth } = require('../middleware/auth');
const admin = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { prayerLimiter } = require('../middleware/rateLimiter');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);

router.post('/', prayerLimiter, optionalAuth, validateBody('prayer'), c.createPrayerRequest);
router.get('/mine', auth, c.getMyPrayerRequests);
router.get('/', auth, admin, c.getPrayerRequests);
router.patch('/:id/status', auth, admin, validateBody('prayerStatus'), c.updatePrayerStatus);
router.delete('/:id', auth, admin, c.deletePrayerRequest);

module.exports = router;
