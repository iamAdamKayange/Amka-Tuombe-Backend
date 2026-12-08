const pool = require('../config/db');
const { verifyToken, bearerToken } = require('../utils/token');

async function loadUserFromToken(token) {
  const decoded = verifyToken(token);
  const { rows } = await pool.query(
    `SELECT id, email, full_name, role, avatar_url, token_version
     FROM users WHERE id = $1`,
    [decoded.userId],
  );
  const user = rows[0];
  if (!user) return null;
  // Password reset / "log out everywhere" bumps token_version.
  if (Number(decoded.tv || 0) !== Number(user.token_version || 0)) return null;
  return user;
}

// Requires a valid session. Always answers 401 for missing/expired/revoked
// tokens so the app knows to send the user back to login.
async function auth(req, res, next) {
  const token = bearerToken(req);
  if (!token) return res.status(401).json({ error: 'Tafadhali ingia kwanza', code: 'NO_TOKEN' });

  try {
    const user = await loadUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Session imeisha, ingia tena', code: 'SESSION_EXPIRED' });
    }
    req.user = user;
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
      return res.status(401).json({ error: 'Session imeisha, ingia tena', code: 'SESSION_EXPIRED' });
    }
    return next(err);
  }
}

// Attaches req.user when a valid token is present; never rejects.
async function optionalAuth(req, res, next) {
  req.user = null;
  const token = bearerToken(req);
  if (!token) return next();
  try {
    req.user = await loadUserFromToken(token);
  } catch (_) {
    req.user = null;
  }
  return next();
}

module.exports = auth;
module.exports.auth = auth;
module.exports.optionalAuth = optionalAuth;
module.exports.loadUserFromToken = loadUserFromToken;
