const express = require('express');
const c = require('../controllers/adminController');
const auth = require('../middleware/auth');
const { requireRole, staff } = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
const admin = requireRole('admin');
router.param('id', uuidParam);
router.use(auth);

// Admins and moderators
router.get('/comments', staff, c.listComments);

// Admins only
router.get('/stats', admin, c.stats);
router.get('/users', admin, c.listUsers);
router.post('/users', admin, validateBody('adminCreateUser'), c.createUser);
router.patch('/users/:id/role', admin, validateBody('userRole'), c.setUserRole);
router.post('/notifications', admin, validateBody('broadcast'), c.broadcast);

// Old app versions: direct video upload was retired for Cloudflare Stream.
router.post('/upload-video', admin, (req, res) => res.status(410).json({
  error: 'Tumia /api/upload/signature?type=video kupata Cloudflare Stream upload URL.',
}));

module.exports = router;
