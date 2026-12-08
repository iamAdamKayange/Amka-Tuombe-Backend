const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');

const uploadDir = process.env.UPLOAD_TMP_DIR || path.join(os.tmpdir(), 'amka-uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// Never trust the client filename: keep only a short, safe extension.
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 8);
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

function filterBy(prefixes, message) {
  return (req, file, cb) => {
    if (prefixes.some((prefix) => (file.mimetype || '').startsWith(prefix))) {
      return cb(null, true);
    }
    const error = new Error(message);
    error.status = 400;
    return cb(error, false);
  };
}

const upload = multer({
  storage,
  fileFilter: filterBy(['video/', 'audio/', 'image/'], 'Faili la video, audio au picha pekee linaruhusiwa'),
  limits: { fileSize: Number(process.env.MAX_MEDIA_UPLOAD_MB || 500) * 1024 * 1024 },
});

const imageUpload = multer({
  storage,
  fileFilter: filterBy(['image/'], 'Picha pekee inaruhusiwa'),
  limits: { fileSize: Number(process.env.MAX_IMAGE_UPLOAD_MB || 8) * 1024 * 1024 },
});

module.exports = upload;
module.exports.upload = upload;
module.exports.imageUpload = imageUpload;
module.exports.uploadDir = uploadDir;
