const express = require('express');
const c = require('../controllers/adminController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
router.param('id', uuidParam);
router.use(auth, admin);

router.get('/stats', c.stats);
router.get('/users', c.listUsers);
router.patch('/users/:id/role', validateBody('userRole'), c.setUserRole);

// Old app versions: direct video upload was retired for Cloudflare Stream.
router.post('/upload-video', (req, res) => res.status(410).json({
  error: 'Tumia /api/upload/signature?type=video kupata Cloudflare Stream upload URL.',
}));

module.exports = router;
