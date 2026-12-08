const express = require('express');
const c = require('../controllers/shareController');

const router = express.Router();

router.get('/.well-known/assetlinks.json', c.assetLinks);
router.get('/v/:id', c.teachingPage);
router.get('/a/:id', c.audioPage);

module.exports = router;
