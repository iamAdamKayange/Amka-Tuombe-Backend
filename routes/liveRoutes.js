const express = require('express');
const c = require('../controllers/liveController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);

router.get('/current', c.getCurrentLive);
router.post('/start', auth, admin, validateBody('startLive'), c.startLive);
router.post('/end', auth, admin, c.endLive);

router.get('/schedule', c.getSchedule);
router.post('/schedule', auth, admin, validateBody('liveSchedule'), c.createSchedule);
router.put('/schedule/:id', auth, admin, validateBody('liveSchedule'), c.updateSchedule);
router.delete('/schedule/:id', auth, admin, c.deleteSchedule);

module.exports = router;
