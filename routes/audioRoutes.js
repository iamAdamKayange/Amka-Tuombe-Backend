const express = require('express');
const c = require('../controllers/audioController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { upload } = require('../middleware/upload');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);

router.get('/', c.getAllAudio);
router.post(
  '/upload',
  auth,
  admin,
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  c.createAudio,
);
router.get('/:id', c.getAudioById);
router.patch('/:id', auth, admin, validateBody('updateMedia'), c.updateAudio);
router.delete('/:id', auth, admin, c.deleteAudio);

module.exports = router;
