const pool = require('../config/db');

class WatchProgress {
  static async upsert({ userId, mediaType, mediaId, position, duration }) {
    const { rows } = await pool.query(
      `INSERT INTO watch_progress (user_id, media_type, media_id, position_seconds, duration_seconds, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id, media_type, media_id)
       DO UPDATE SET position_seconds = EXCLUDED.position_seconds,
                     duration_seconds = GREATEST(EXCLUDED.duration_seconds, watch_progress.duration_seconds),
                     updated_at = NOW()
       RETURNING *`,
      [userId, mediaType, mediaId, Math.round(position), Math.round(duration || 0)],
    );
    return rows[0];
  }

  static async get(userId, mediaType, mediaId) {
    const { rows } = await pool.query(
      `SELECT * FROM watch_progress
       WHERE user_id = $1 AND media_type = $2 AND media_id = $3`,
      [userId, mediaType, mediaId],
    );
    return rows[0];
  }

  // Unfinished items (< 95% watched), newest first.
  static async continueList(userId, limit = 10) {
    const unfinished = `p.position_seconds >= 5
      AND (p.duration_seconds = 0 OR p.position_seconds < p.duration_seconds * 0.95)`;

    const { rows: videos } = await pool.query(
      `SELECT p.media_type, p.media_id, p.position_seconds, p.duration_seconds, p.updated_at,
              row_to_json(t.*) AS item
       FROM watch_progress p
       JOIN teachings t ON t.id = p.media_id
       WHERE p.user_id = $1 AND p.media_type = 'video' AND t.status = 'completed' AND ${unfinished}
       ORDER BY p.updated_at DESC
       LIMIT $2`,
      [userId, limit],
    );

    const { rows: audio } = await pool.query(
      `SELECT p.media_type, p.media_id, p.position_seconds, p.duration_seconds, p.updated_at,
              row_to_json(a.*) AS item
       FROM watch_progress p
       JOIN audio_sermons a ON a.id = p.media_id
       WHERE p.user_id = $1 AND p.media_type = 'audio' AND ${unfinished}
       ORDER BY p.updated_at DESC
       LIMIT $2`,
      [userId, limit],
    );

    return [...videos, ...audio]
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
      .slice(0, limit);
  }

  static async remove(userId, mediaType, mediaId) {
    await pool.query(
      'DELETE FROM watch_progress WHERE user_id = $1 AND media_type = $2 AND media_id = $3',
      [userId, mediaType, mediaId],
    );
  }
}

module.exports = WatchProgress;
