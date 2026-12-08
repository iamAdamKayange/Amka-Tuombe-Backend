const express = require('express');
const c = require('../controllers/dailyVerseController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);

router.get('/today', c.today);
router.get('/', auth, admin, c.list);
router.post('/', auth, admin, validateBody('dailyVerse'), c.upsert);
router.delete('/:id', auth, admin, c.remove);

module.exports = router;
