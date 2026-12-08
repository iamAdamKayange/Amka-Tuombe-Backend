const bcrypt = require('bcryptjs');
const User = require('../models/User');
const PasswordReset = require('../models/PasswordReset');
const { signToken } = require('../utils/token');
const { serializeUser } = require('../services/serializers');
const { sendPasswordResetCode } = require('../services/emailService');
const { deleteObject, extractR2Key, uploadImage } = require('../services/r2Service');

const BCRYPT_ROUNDS = 10;

function authResponse(user, req) {
  return { token: signToken(user), user: serializeUser(user, req) };
}

exports.register = async (req, res) => {
  const { email, password, fullName } = req.body;
  const existing = await User.findByEmail(email);
  if (existing) return res.status(400).json({ error: 'Email hii tayari imesajiliwa' });

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const user = await User.create({ email, passwordHash, fullName, role: 'user' });
    return res.status(201).json(authResponse(user, req));
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ error: 'Email hii tayari imesajiliwa' });
    }
    throw error;
  }
};

exports.login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findByEmail(email);
  const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!valid) return res.status(401).json({ error: 'Email au password si sahihi' });
  return res.json(authResponse(user, req));
};

exports.getMe = async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ error: 'Mtumiaji hajapatikana' });
  return res.json({ user: serializeUser(user, req) });
};

exports.updateMe = async (req, res) => {
  const fullName = req.body.fullName || req.body.full_name;
  const { email } = req.body;

  const existing = await User.findByEmail(email);
  if (existing && existing.id !== req.user.id) {
    return res.status(400).json({ error: 'Email hii tayari imesajiliwa' });
  }

  const user = await User.updateProfile(req.user.id, { email, fullName });
  return res.json({ user: serializeUser(user, req) });
};

exports.uploadAvatar = async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Picha ya profile inahitajika' });

  const previous = await User.findById(req.user.id);
  const result = await uploadImage(req.file.path, {
    title: `profile_${req.user.id}`,
    originalName: req.file.originalname,
    contentType: req.file.mimetype,
  });
  const user = await User.updateProfile(req.user.id, { avatarUrl: result.key });

  const oldKey = extractR2Key(previous?.avatar_url);
  if (oldKey && oldKey !== result.key) deleteObject(oldKey).catch(() => {});

  const serialized = serializeUser(user, req);
  return res.status(201).json({
    user: serialized,
    avatarUrl: serialized.avatarUrl,
    avatar_url: serialized.avatarUrl,
  });
};

exports.deleteMe = async (req, res) => {
  const deleted = await User.deleteById(req.user.id);
  if (!deleted) return res.status(404).json({ error: 'Mtumiaji hajapatikana' });

  const avatarKey = extractR2Key(deleted.avatar_url);
  if (avatarKey) await deleteObject(avatarKey);

  return res.json({ message: 'Akaunti imefutwa' });
};

exports.changePassword = async (req, res) => {
  const user = await User.findWithPasswordById(req.user.id);
  const valid = user ? await bcrypt.compare(req.body.currentPassword, user.password_hash) : false;
  if (!valid) return res.status(400).json({ error: 'Password ya sasa si sahihi' });

  const passwordHash = await bcrypt.hash(req.body.newPassword, BCRYPT_ROUNDS);
  const updated = await User.setPassword(user.id, passwordHash);
  // Other devices are logged out; this one gets a fresh token.
  return res.json({ message: 'Password imebadilishwa', ...authResponse(updated, req) });
};

const GENERIC_RESET_MESSAGE =
  'Kama email hiyo imesajiliwa, tumetuma code ya kubadili password. Angalia inbox au spam.';

exports.forgotPassword = async (req, res) => {
  const user = await User.findByEmail(req.body.email);
  if (user) {
    const { code, ttlMinutes } = await PasswordReset.issue(user.id);
    await sendPasswordResetCode({
      to: user.email,
      name: user.full_name,
      code,
      ttlMinutes,
    }).catch((error) => console.error('Password reset email error:', error.message));
  }
  // Same answer either way so nobody can discover which emails exist.
  return res.json({ message: GENERIC_RESET_MESSAGE });
};

exports.resetPassword = async (req, res) => {
  const { email, code, newPassword } = req.body;
  const user = await User.findByEmail(email);
  const valid = user ? await PasswordReset.consume(user.id, code) : false;
  if (!valid) return res.status(400).json({ error: 'Code si sahihi au imeisha muda' });

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const updated = await User.setPassword(user.id, passwordHash);
  return res.json({ message: 'Password imebadilishwa', ...authResponse(updated, req) });
};
