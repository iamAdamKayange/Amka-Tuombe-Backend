const express = require('express');
const progress = require('../controllers/progressController');
const auth = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();
router.use(auth);

router.get('/progress', progress.list);
router.put('/progress', validateBody('progress'), progress.save);
router.get('/progress/:mediaType/:mediaId', progress.get);
router.delete('/progress/:mediaType/:mediaId', progress.remove);

module.exports = router;
