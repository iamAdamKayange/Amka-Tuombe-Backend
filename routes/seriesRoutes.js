const express = require('express');
const c = require('../controllers/seriesController');
const { auth, optionalAuth } = require('../middleware/auth');
const admin = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);

router.get('/', c.list);
router.get('/:id', optionalAuth, c.get);
router.post('/', auth, admin, validateBody('series'), c.create);
router.put('/:id', auth, admin, validateBody('series'), c.update);
router.delete('/:id', auth, admin, c.remove);

module.exports = router;
