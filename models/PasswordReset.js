const crypto = require('crypto');
const pool = require('../config/db');

const CODE_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;

function hashCode(userId, code) {
  return crypto
    .createHmac('sha256', process.env.JWT_SECRET || 'reset')
    .update(`${userId}:${code}`)
    .digest('hex');
}

class PasswordReset {
  // Creates a new 6-digit code (invalidating older ones) and returns it.
  static async issue(userId) {
    const code = String(crypto.randomInt(100000, 1000000));
    await pool.query(
      'UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    await pool.query(
      `INSERT INTO password_resets (user_id, code_hash, expires_at)
       VALUES ($1, $2, NOW() + ($3::int * INTERVAL '1 minute'))`,
      [userId, hashCode(userId, code), CODE_TTL_MINUTES],
    );
    return { code, ttlMinutes: CODE_TTL_MINUTES };
  }

  // Returns true and consumes the code when it is valid.
  static async consume(userId, code) {
    const { rows } = await pool.query(
      `SELECT * FROM password_resets
       WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const reset = rows[0];
    if (!reset || reset.attempts >= MAX_ATTEMPTS) return false;

    const expected = Buffer.from(reset.code_hash, 'hex');
    const actual = Buffer.from(hashCode(userId, code), 'hex');
    const valid = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

    if (!valid) {
      await pool.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [reset.id]);
      return false;
    }

    await pool.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [reset.id]);
    return true;
  }
}

module.exports = PasswordReset;
