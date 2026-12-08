const pool = require('../config/db');

// $1 is always the viewer's user id (or NULL) so we can tell them whether
// they already liked each comment.
const SELECT_COMMENT = `
  SELECT c.*,
         c.likes_count AS likes,
         CASE
           WHEN $1::uuid IS NULL THEN FALSE
           ELSE EXISTS (
             SELECT 1 FROM comment_likes cl
             WHERE cl.comment_id = c.id AND cl.user_id = $1::uuid
           )
         END AS is_liked,
         u.full_name AS user_name,
         u.role AS user_role,
         u.avatar_url AS user_avatar_url
  FROM comments c
  JOIN users u ON c.user_id = u.id
`;

class Comment {
  static async create({ teachingId, userId, content, parentId = null }) {
    const { rows } = await pool.query(
      `INSERT INTO comments (teaching_id, user_id, content, parent_id)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [teachingId, userId, content, parentId],
    );
    return rows[0];
  }

  static async findById(id, viewerId = null) {
    const { rows } = await pool.query(`${SELECT_COMMENT} WHERE c.id = $2`, [viewerId, id]);
    return rows[0];
  }

  static async findByTeachingId(teachingId, page = 1, limit = 20, sort = 'newest', viewerId = null) {
    const offset = (page - 1) * limit;
    const orderBy = sort === 'oldest'
      ? 'c.is_pinned DESC, c.created_at ASC'
      : sort === 'liked'
        ? 'c.is_pinned DESC, c.likes_count DESC, c.created_at DESC'
        : 'c.is_pinned DESC, c.created_at DESC';

    const { rows } = await pool.query(
      `${SELECT_COMMENT}
       WHERE c.teaching_id = $2 AND c.parent_id IS NULL
       ORDER BY ${orderBy}
       LIMIT $3 OFFSET $4`,
      [viewerId, teachingId, limit, offset],
    );

    if (rows.length === 0) return rows;

    const { rows: replies } = await pool.query(
      `${SELECT_COMMENT}
       WHERE c.parent_id = ANY($2::uuid[])
       ORDER BY c.created_at ASC`,
      [viewerId, rows.map((row) => row.id)],
    );

    const repliesByParent = replies.reduce((acc, reply) => {
      (acc[reply.parent_id] = acc[reply.parent_id] || []).push(reply);
      return acc;
    }, {});

    return rows.map((row) => ({ ...row, replies: repliesByParent[row.id] || [] }));
  }

  static async deleteById(id) {
    const { rowCount } = await pool.query('DELETE FROM comments WHERE id = $1', [id]);
    return rowCount > 0;
  }

  static async updateContent(id, content) {
    const { rows } = await pool.query(
      `UPDATE comments
       SET content = $1, edited_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [content, id],
    );
    return rows[0];
  }

  // Returns { liked, likes }.
  static async toggleLike(commentId, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING RETURNING 1`,
        [commentId, userId],
      );
      let liked;
      if (inserted.rowCount > 0) {
        await client.query('UPDATE comments SET likes_count = likes_count + 1 WHERE id = $1', [commentId]);
        liked = true;
      } else {
        await client.query(
          'DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2',
          [commentId, userId],
        );
        await client.query(
          'UPDATE comments SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = $1',
          [commentId],
        );
        liked = false;
      }
      const { rows } = await client.query('SELECT likes_count FROM comments WHERE id = $1', [commentId]);
      await client.query('COMMIT');
      return { liked, likes: rows[0]?.likes_count ?? 0 };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async setPinned(id, isPinned) {
    const { rows } = await pool.query(
      'UPDATE comments SET is_pinned = $1 WHERE id = $2 RETURNING *',
      [isPinned, id],
    );
    return rows[0];
  }
}

module.exports = Comment;
