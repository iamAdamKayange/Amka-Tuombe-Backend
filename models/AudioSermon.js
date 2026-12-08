const pool = require('../config/db');

const SELECT_AUDIO = `
  SELECT a.*, u.full_name AS author_name, s.title AS series_title
  FROM audio_sermons a
  LEFT JOIN users u ON a.created_by = u.id
  LEFT JOIN series s ON a.series_id = s.id
`;

class AudioSermon {
  static async create({ title, description, audioUrl, duration, thumbnail, createdBy, cloudinaryPublicId, seriesId }) {
    const { rows } = await pool.query(
      `INSERT INTO audio_sermons (
         title, description, audio_url, duration, thumbnail, created_by,
         cloudinary_public_id, series_id, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       RETURNING *`,
      [
        title,
        description || '',
        audioUrl,
        duration || null,
        thumbnail || null,
        createdBy,
        cloudinaryPublicId || null,
        seriesId || null,
      ],
    );
    return rows[0];
  }

  static async findAll({ limit = 20, offset = 0, seriesId = null, search = null } = {}) {
    const { rows } = await pool.query(
      `${SELECT_AUDIO}
       WHERE ($1::uuid IS NULL OR a.series_id = $1::uuid)
         AND ($2::text IS NULL OR a.title ILIKE $2 OR a.description ILIKE $2)
       ORDER BY a.created_at DESC
       LIMIT $3 OFFSET $4`,
      [seriesId, search, limit, offset],
    );
    return rows;
  }

  static async findById(id) {
    const { rows } = await pool.query(`${SELECT_AUDIO} WHERE a.id = $1`, [id]);
    return rows[0];
  }

  static async incrementPlays(id) {
    await pool.query('UPDATE audio_sermons SET plays_count = plays_count + 1 WHERE id = $1', [id]);
  }

  static async update(id, { title, description, thumbnail, duration, seriesId }) {
    const { rows } = await pool.query(
      `UPDATE audio_sermons
       SET title = $1,
           description = $2,
           thumbnail = $3,
           duration = $4,
           series_id = CASE WHEN $6::boolean THEN $5::uuid ELSE series_id END
       WHERE id = $7
       RETURNING *`,
      [
        title,
        description,
        thumbnail || null,
        duration || null,
        seriesId || null,
        seriesId !== undefined,
        id,
      ],
    );
    return rows[0];
  }

  static async deleteById(id) {
    await pool.query(
      "DELETE FROM watch_progress WHERE media_type = 'audio' AND media_id = $1",
      [id],
    );
    const { rows } = await pool.query('DELETE FROM audio_sermons WHERE id = $1 RETURNING *', [id]);
    return rows[0];
  }
}

module.exports = AudioSermon;
