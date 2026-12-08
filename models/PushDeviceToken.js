const pool = require('../config/db');

function normalizeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

class PushDeviceToken {
  static async upsert({
    token,
    platform = null,
    userId = null,
    installCutoffAt = null,
  }) {
    const { rows } = await pool.query(
      `INSERT INTO push_device_tokens (
         token,
         platform,
         user_id,
         install_cutoff_at,
         is_active,
         last_seen_at
       )
       VALUES ($1, $2, $3, $4, true, NOW())
       ON CONFLICT (token)
       DO UPDATE SET
         platform = COALESCE(EXCLUDED.platform, push_device_tokens.platform),
         user_id = EXCLUDED.user_id,
         install_cutoff_at = COALESCE(
           EXCLUDED.install_cutoff_at,
           push_device_tokens.install_cutoff_at
         ),
         is_active = true,
         last_seen_at = NOW()
       RETURNING *`,
      [token, platform, userId, normalizeDate(installCutoffAt)],
    );
    return rows[0];
  }

  // Keyset pagination by id so deactivating tokens mid-send never skips devices.
  static async findActiveTokenPage({ limit = 500, afterId = null } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 1000);
    const { rows } = await pool.query(
      `SELECT id, token
       FROM push_device_tokens
       WHERE is_active = true
         AND ($2::uuid IS NULL OR id > $2::uuid)
       ORDER BY id ASC
       LIMIT $1`,
      [safeLimit, afterId],
    );
    return rows;
  }

  static async findActiveAdminTokens({ limit = 500 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 1000);
    const { rows } = await pool.query(
      `SELECT p.token
       FROM push_device_tokens p
       INNER JOIN users u ON p.user_id = u.id
       WHERE p.is_active = true
         AND u.role = 'admin'
       ORDER BY p.last_seen_at DESC
       LIMIT $1`,
      [safeLimit],
    );
    return rows.map((row) => row.token);
  }

  static async findActiveTokensForUser(userId, { limit = 20 } = {}) {
    const { rows } = await pool.query(
      `SELECT token
       FROM push_device_tokens
       WHERE is_active = true AND user_id = $1
       ORDER BY last_seen_at DESC
       LIMIT $2`,
      [userId, limit],
    );
    return rows.map((row) => row.token);
  }

  static async countActive() {
    const { rows } = await pool.query(
      'SELECT COUNT(*)::int AS count FROM push_device_tokens WHERE is_active = true',
    );
    return rows[0].count;
  }

  static async deactivate(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return;
    await pool.query(
      `UPDATE push_device_tokens
       SET is_active = false
       WHERE token = ANY($1::text[])`,
      [tokens],
    );
  }
}

module.exports = PushDeviceToken;
