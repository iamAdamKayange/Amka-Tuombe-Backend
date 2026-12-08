const pool = require('../config/db');

class LiveSchedule {
  static async upcoming(limit = 10) {
    const { rows } = await pool.query(
      `SELECT * FROM live_schedules
       WHERE starts_at > NOW() - INTERVAL '2 hours'
       ORDER BY starts_at ASC
       LIMIT $1`,
      [limit],
    );
    return rows;
  }

  static async create({ title, description, startsAt, streamUrl, createdBy }) {
    const { rows } = await pool.query(
      `INSERT INTO live_schedules (title, description, starts_at, stream_url, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [title, description || '', startsAt, streamUrl || null, createdBy || null],
    );
    return rows[0];
  }

  static async update(id, { title, description, startsAt, streamUrl }) {
    const { rows } = await pool.query(
      `UPDATE live_schedules
       SET title = $1, description = $2, starts_at = $3, stream_url = $4,
           reminder_sent_at = CASE WHEN starts_at <> $3 THEN NULL ELSE reminder_sent_at END
       WHERE id = $5
       RETURNING *`,
      [title, description || '', startsAt, streamUrl || null, id],
    );
    return rows[0];
  }

  static async deleteById(id) {
    const { rows } = await pool.query('DELETE FROM live_schedules WHERE id = $1 RETURNING *', [id]);
    return rows[0];
  }

  // Claims schedules starting within `minutes` that have not been reminded yet.
  static async claimDueReminders(minutes = 15) {
    const { rows } = await pool.query(
      `UPDATE live_schedules
       SET reminder_sent_at = NOW()
       WHERE reminder_sent_at IS NULL
         AND starts_at > NOW()
         AND starts_at <= NOW() + ($1::int * INTERVAL '1 minute')
       RETURNING *`,
      [minutes],
    );
    return rows;
  }
}

module.exports = LiveSchedule;
