const pool = require('../config/db');

const COLUMNS = `id, to_char(verse_date, 'YYYY-MM-DD') AS verse_date, reference, text,
  notified_at, created_at, updated_at`;

class DailyVerse {
  // The verse for `date`, or the most recent one before it.
  static async forDate(date) {
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM daily_verses
       WHERE verse_date <= $1::date
       ORDER BY verse_date DESC
       LIMIT 1`,
      [date],
    );
    return rows[0];
  }

  static async list({ limit = 60, offset = 0 } = {}) {
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM daily_verses
       ORDER BY verse_date DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return rows;
  }

  static async upsert({ verseDate, reference, text, createdBy }) {
    const { rows } = await pool.query(
      `INSERT INTO daily_verses (verse_date, reference, text, created_by)
       VALUES ($1::date, $2, $3, $4)
       ON CONFLICT (verse_date)
       DO UPDATE SET reference = EXCLUDED.reference, text = EXCLUDED.text
       RETURNING ${COLUMNS}`,
      [verseDate, reference, text, createdBy || null],
    );
    return rows[0];
  }

  static async deleteById(id) {
    const { rows } = await pool.query(
      `DELETE FROM daily_verses WHERE id = $1 RETURNING ${COLUMNS}`,
      [id],
    );
    return rows[0];
  }

  // Marks today's verse as notified; returns it only the first time.
  static async claimForNotification(date) {
    const { rows } = await pool.query(
      `UPDATE daily_verses SET notified_at = NOW()
       WHERE verse_date = $1::date AND notified_at IS NULL
       RETURNING ${COLUMNS}`,
      [date],
    );
    return rows[0] || null;
  }
}

module.exports = DailyVerse;
