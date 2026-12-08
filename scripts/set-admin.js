#!/usr/bin/env node
/*
 * Create a user or promote an existing one, and set the password.
 *
 *   node scripts/set-admin.js <email> <password> [role] [full name]
 *   docker compose exec api node scripts/set-admin.js you@mail.com 'secret' admin "Jina Lako"
 *
 * role defaults to "admin". Existing sessions of that user are signed out
 * (token_version is bumped).
 */
require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const pool = require('../config/db');

async function main() {
  const [email, password, role = 'admin', ...nameParts] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Usage: node scripts/set-admin.js <email> <password> [admin|moderator|user] [full name]');
    process.exit(1);
  }
  if (!['admin', 'moderator', 'user'].includes(role)) {
    console.error(`Role si sahihi: ${role}`);
    process.exit(1);
  }
  if (password.length < 6) {
    console.error('Password iwe angalau herufi 6');
    process.exit(1);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const fullName = nameParts.join(' ').trim() || normalizedEmail.split('@')[0];
  const hash = await bcrypt.hash(password, 10);

  const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [normalizedEmail]);
  let row;
  if (existing.rows[0]) {
    ({ rows: [row] } = await pool.query(
      `UPDATE users
          SET password_hash = $2, role = $3,
              token_version = COALESCE(token_version, 0) + 1, updated_at = NOW()
        WHERE id = $1
        RETURNING id, email, full_name, role`,
      [existing.rows[0].id, hash, role],
    ));
    console.log('✔ Mtumiaji amesasishwa:', row);
  } else {
    ({ rows: [row] } = await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, full_name, role`,
      [normalizedEmail, hash, fullName, role],
    ));
    console.log('✔ Mtumiaji ameundwa:', row);
  }
}

main()
  .catch((error) => { console.error('✘', error.message); process.exitCode = 1; })
  .finally(() => pool.end());
