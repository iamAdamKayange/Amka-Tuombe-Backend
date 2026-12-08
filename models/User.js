const pool = require('../config/db');

const PUBLIC_COLUMNS = 'id, email, full_name, role, avatar_url, token_version, created_at';

function normalizeEmail(email) {
  return (email || '').toString().trim().toLowerCase();
}

class User {
  static async create({ email, passwordHash, fullName, role = 'user' }) {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING ${PUBLIC_COLUMNS}`,
      [normalizeEmail(email), passwordHash, fullName, role],
    );
    return rows[0];
  }

  // Includes password_hash: only for auth checks, never send to clients.
  static async findByEmail(email) {
    const { rows } = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = $1',
      [normalizeEmail(email)],
    );
    return rows[0];
  }

  static async findById(id) {
    const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
    return rows[0];
  }

  static async findWithPasswordById(id) {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0];
  }

  static async updateProfile(id, { email, fullName, avatarUrl }) {
    const { rows } = await pool.query(
      `UPDATE users
       SET email = COALESCE($1, email),
           full_name = COALESCE($2, full_name),
           avatar_url = COALESCE($3, avatar_url)
       WHERE id = $4
       RETURNING ${PUBLIC_COLUMNS}`,
      [email ? normalizeEmail(email) : null, fullName || null, avatarUrl || null, id],
    );
    return rows[0];
  }

  // Sets a new password and revokes every existing session.
  static async setPassword(id, passwordHash) {
    const { rows } = await pool.query(
      `UPDATE users
       SET password_hash = $1, token_version = token_version + 1
       WHERE id = $2
       RETURNING ${PUBLIC_COLUMNS}`,
      [passwordHash, id],
    );
    return rows[0];
  }

  static async setRole(id, role) {
    const { rows } = await pool.query(
      `UPDATE users SET role = $1, token_version = token_version + 1
       WHERE id = $2
       RETURNING ${PUBLIC_COLUMNS}`,
      [role, id],
    );
    return rows[0];
  }

  static async list({ search = null, limit = 50, offset = 0 } = {}) {
    const { rows } = await pool.query(
      `SELECT id, email, full_name, role, avatar_url, created_at
       FROM users
       WHERE ($1::text IS NULL OR email ILIKE $1 OR full_name ILIKE $1)
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [search, limit, offset],
    );
    return rows;
  }

  static async deleteById(id) {
    const { rows } = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id, email, full_name, role, avatar_url',
      [id],
    );
    return rows[0];
  }
}

User.normalizeEmail = normalizeEmail;

module.exports = User;
