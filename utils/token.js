const jwt = require('jsonwebtoken');

const TOKEN_TTL = process.env.JWT_EXPIRES_IN || '30d';

function signToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      role: user.role,
      tv: Number(user.token_version || 0),
    },
    process.env.JWT_SECRET,
    { expiresIn: TOKEN_TTL },
  );
}

function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

function bearerToken(req) {
  const header = req.headers?.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

module.exports = { signToken, verifyToken, bearerToken };
