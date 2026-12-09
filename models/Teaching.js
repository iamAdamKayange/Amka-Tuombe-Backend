const pool = require('../config/db');

const SELECT_TEACHING = `
  SELECT t.*,
         (SELECT COUNT(*) FROM comments c WHERE c.teaching_id = t.id)::int AS comments_count,
         u.full_name AS author_name,
         s.title AS series_title,
         CASE
           WHEN $1::uuid IS NULL THEN FALSE
           ELSE EXISTS (
             SELECT 1 FROM likes l WHERE l.teaching_id = t.id AND l.user_id = $1::uuid
           )
         END AS is_liked
  FROM teachings t
  LEFT JOIN users u ON t.created_by = u.id
  LEFT JOIN series s ON t.series_id = s.id
`;

class Teaching {
  static async create({
    title,
    description,
    url,
    thumbnail,
    duration,
    createdBy,
    cloudinaryPublicId,
    streamUid,
    seriesId,
    status = 'completed',
    isShort = false,
  }) {
    const { rows } = await pool.query(
      `INSERT INTO teachings (
         title, description, url, video_url, thumbnail, duration, created_by,
         cloudinary_public_id, stream_uid, series_id, status, is_short, created_at
       )
       VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
       RETURNING *`,
      [
        title,
        description || '',
        url,
        thumbnail || null,
        duration || null,
        createdBy,
        cloudinaryPublicId || null,
        streamUid || null,
        seriesId || null,
        status,
        Boolean(isShort),
      ],
    );
    return rows[0];
  }

  // type: 'video' (default, long videos only), 'short' or 'all'.
  static async findAll({ limit = 20, offset = 0, userId = null, seriesId = null, search = null, type = 'video' } = {}) {
    const shortFilter = type === 'all' ? null : type === 'short';
    const { rows } = await pool.query(
      `${SELECT_TEACHING}
       WHERE t.status = 'completed'
         AND ($2::uuid IS NULL OR t.series_id = $2::uuid)
         AND ($3::text IS NULL OR t.title ILIKE $3 OR t.description ILIKE $3)
         AND ($6::boolean IS NULL OR t.is_short = $6::boolean)
       ORDER BY t.created_at DESC
       LIMIT $4 OFFSET $5`,
      [userId, seriesId, search, limit, offset, shortFilter],
    );
    return rows;
  }

  static async findById(id, userId = null) {
    const { rows } = await pool.query(`${SELECT_TEACHING} WHERE t.id = $2`, [userId, id]);
    return rows[0];
  }

  static async findAllForAdmin({ limit = 50, offset = 0 } = {}) {
    const { rows } = await pool.query(
      `${SELECT_TEACHING}
       ORDER BY t.created_at DESC
       LIMIT $2 OFFSET $3`,
      [null, limit, offset],
    );
    return rows;
  }

  // Atomic like toggle. Returns { liked, likesCount }.
  static async toggleLike(id, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO likes (teaching_id, user_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING RETURNING 1`,
        [id, userId],
      );
      let liked;
      if (inserted.rowCount > 0) {
        await client.query('UPDATE teachings SET likes_count = likes_count + 1 WHERE id = $1', [id]);
        liked = true;
      } else {
        await client.query('DELETE FROM likes WHERE teaching_id = $1 AND user_id = $2', [id, userId]);
        await client.query(
          'UPDATE teachings SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = $1',
          [id],
        );
        liked = false;
      }
      const { rows } = await client.query('SELECT likes_count FROM teachings WHERE id = $1', [id]);
      await client.query('COMMIT');
      return { liked, likesCount: rows[0]?.likes_count ?? 0 };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async incrementViews(id) {
    const { rows } = await pool.query(
      `UPDATE teachings SET views_count = COALESCE(views_count, 0) + 1
       WHERE id = $1 RETURNING views_count`,
      [id],
    );
    return rows[0]?.views_count ?? null;
  }

  static async incrementDownloads(id) {
    await pool.query(
      'UPDATE teachings SET downloads_count = COALESCE(downloads_count, 0) + 1 WHERE id = $1',
      [id],
    );
  }

  static async update(id, { title, description, thumbnail, duration, seriesId, isShort }) {
    const { rows } = await pool.query(
      `UPDATE teachings
       SET title = $1,
           description = $2,
           thumbnail = $3,
           duration = $4,
           series_id = CASE WHEN $6::boolean THEN $5::uuid ELSE series_id END,
           is_short = COALESCE($8::boolean, is_short)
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
        typeof isShort === 'boolean' ? isShort : null,
      ],
    );
    return rows[0];
  }

  static async setStatus(id, status) {
    const { rows } = await pool.query(
      'UPDATE teachings SET status = $1 WHERE id = $2 RETURNING *',
      [status, id],
    );
    return rows[0];
  }

  static async markAnnounced(id) {
    const { rows } = await pool.query(
      `UPDATE teachings SET announced_at = NOW()
       WHERE id = $1 AND announced_at IS NULL
       RETURNING *`,
      [id],
    );
    return rows[0] || null;
  }

  static async setDownloadUrl(id, downloadUrl) {
    await pool.query('UPDATE teachings SET download_url = $1 WHERE id = $2', [downloadUrl, id]);
  }

  static async findProcessingStreams(limit = 20) {
    const { rows } = await pool.query(
      `SELECT * FROM teachings
       WHERE status = 'processing'
         AND stream_uid IS NOT NULL
         AND created_at > NOW() - INTERVAL '3 days'
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit],
    );
    return rows;
  }

  static async findStreamsMissingDownloads(limit = 5) {
    const { rows } = await pool.query(
      `SELECT * FROM teachings
       WHERE status = 'completed'
         AND stream_uid IS NOT NULL
         AND download_url IS NULL
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit],
    );
    return rows;
  }

  static async findByStreamUid(uid) {
    const { rows } = await pool.query('SELECT * FROM teachings WHERE stream_uid = $1', [uid]);
    return rows[0];
  }

  static async deleteById(id) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM likes WHERE teaching_id = $1', [id]);
      await client.query('DELETE FROM comments WHERE teaching_id = $1', [id]);
      await client.query(
        "DELETE FROM watch_progress WHERE media_type = 'video' AND media_id = $1",
        [id],
      );
      const { rows } = await client.query('DELETE FROM teachings WHERE id = $1 RETURNING *', [id]);
      await client.query('COMMIT');
      return rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = Teaching;
