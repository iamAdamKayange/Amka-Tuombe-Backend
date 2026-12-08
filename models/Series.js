const pool = require('../config/db');

const SELECT_SERIES = `
  SELECT s.*,
         (SELECT COUNT(*) FROM teachings t
           WHERE t.series_id = s.id AND t.status = 'completed')::int AS teachings_count,
         (SELECT COUNT(*) FROM audio_sermons a WHERE a.series_id = s.id)::int AS audio_count
  FROM series s
`;

class Series {
  static async findAll({ search = null } = {}) {
    const { rows } = await pool.query(
      `${SELECT_SERIES}
       WHERE ($1::text IS NULL OR s.title ILIKE $1 OR s.description ILIKE $1)
       ORDER BY s.sort_order ASC, s.created_at DESC`,
      [search],
    );
    return rows;
  }

  static async findById(id) {
    const { rows } = await pool.query(`${SELECT_SERIES} WHERE s.id = $1`, [id]);
    return rows[0];
  }

  static async create({ title, description, thumbnail, sortOrder, createdBy }) {
    const { rows } = await pool.query(
      `INSERT INTO series (title, description, thumbnail, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [title, description || '', thumbnail || null, sortOrder || 0, createdBy || null],
    );
    return rows[0];
  }

  static async update(id, { title, description, thumbnail, sortOrder }) {
    const { rows } = await pool.query(
      `UPDATE series
       SET title = $1, description = $2, thumbnail = $3, sort_order = $4
       WHERE id = $5
       RETURNING *`,
      [title, description || '', thumbnail || null, sortOrder || 0, id],
    );
    return rows[0];
  }

  static async deleteById(id) {
    const { rows } = await pool.query('DELETE FROM series WHERE id = $1 RETURNING *', [id]);
    return rows[0];
  }
}

module.exports = Series;
