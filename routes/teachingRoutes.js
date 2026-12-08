const express = require('express');
const c = require('../controllers/teachingController');
const comments = require('../controllers/commentController');
const { auth, optionalAuth } = require('../middleware/auth');
const { staff, requireRole } = require('../middleware/admin');
const { validateBody } = require('../middleware/validate');
const { viewLimiter } = require('../middleware/rateLimiter');
const { uuidParam } = require('../utils/helpers');

const router = express.Router();
const admin = requireRole('admin');

router.param('id', uuidParam);
router.param('teachingId', uuidParam);
router.param('commentId', uuidParam);

router.get('/', optionalAuth, c.getAllTeachings);
router.get('/admin/all', auth, admin, c.getAdminTeachings);
router.post('/', auth, admin, validateBody('createTeaching'), c.createTeaching);

// Comments (static "comments/..." paths before "/:id")
router.put('/comments/:commentId', auth, validateBody('comment'), comments.updateComment);
router.delete('/comments/:commentId', auth, comments.deleteComment);
router.post('/comments/:commentId/replies', auth, validateBody('comment'), comments.replyToComment);
router.post('/comments/:commentId/like', auth, comments.toggleCommentLike);
router.post('/comments/:commentId/pin', auth, staff, comments.pinComment);
router.post('/comments/:commentId/unpin', auth, staff, comments.unpinComment);

router.get('/:teachingId/comments', optionalAuth, comments.getCommentsByTeaching);
router.post('/:teachingId/comments', auth, validateBody('comment'), comments.addComment);

router.get('/:id/download', c.getTeachingDownload);
router.post('/:id/view', viewLimiter, c.recordView);
router.post('/:id/like', auth, c.toggleLike);
router.get('/:id', optionalAuth, c.getTeachingById);
router.patch('/:id', auth, admin, validateBody('updateMedia'), c.updateTeaching);
router.delete('/:id', auth, admin, c.deleteTeaching);

module.exports = router;
