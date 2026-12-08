const express = require('express');
const { getUploadSignature, uploadImage } = require('../controllers/uploadController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { imageUpload } = require('../middleware/upload');

const router = express.Router();

router.get('/signature', auth, admin, getUploadSignature);
router.post('/image', auth, admin, imageUpload.single('image'), uploadImage);

module.exports = router;
