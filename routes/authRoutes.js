const express = require('express');
const c = require('../controllers/authController');
const { authLimiter, passwordResetLimiter } = require('../middleware/rateLimiter');
const auth = require('../middleware/auth');
const { imageUpload } = require('../middleware/upload');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

router.post('/register', authLimiter, validateBody('register'), c.register);
router.post('/login', authLimiter, validateBody('login'), c.login);
router.post('/forgot-password', passwordResetLimiter, validateBody('forgotPassword'), c.forgotPassword);
router.post('/reset-password', authLimiter, validateBody('resetPassword'), c.resetPassword);

router.get('/me', auth, c.getMe);
router.patch('/me', auth, validateBody('updateProfile'), c.updateMe);
router.post('/me/avatar', auth, imageUpload.single('avatar'), c.uploadAvatar);
router.post('/me/password', auth, authLimiter, validateBody('changePassword'), c.changePassword);
router.delete('/me', auth, c.deleteMe);

module.exports = router;
