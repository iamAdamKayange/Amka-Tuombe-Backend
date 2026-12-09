const express = require('express');
const {
  abortMultipart,
  completeMultipart,
  getUploadSignature,
  multipartPartUrls,
  startMultipart,
  uploadImage,
} = require('../controllers/uploadController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { imageUpload } = require('../middleware/upload');

const router = express.Router();

router.get('/signature', auth, admin, getUploadSignature);
router.post('/image', auth, admin, imageUpload.single('image'), uploadImage);
router.post('/multipart/start', auth, admin, startMultipart);
router.post('/multipart/part-urls', auth, admin, multipartPartUrls);
router.post('/multipart/complete', auth, admin, completeMultipart);
router.post('/multipart/abort', auth, admin, abortMultipart);

module.exports = router;
