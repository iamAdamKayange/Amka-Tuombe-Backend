const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { emitNotificationChanged } = require('../services/realtimeService');
const { serializeUser, serializeTeaching } = require('../services/serializers');
const { pagination, searchTerm } = require('../utils/helpers');

exports.stats = async (req, res) => {
  const [counts, prayers, topVideos, topAudio, growth] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users)::int AS users_total,
        (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '7 days')::int AS users_new_7d,
        (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '30 days')::int AS users_new_30d,
        (SELECT COUNT(*) FROM teachings WHERE status = 'completed')::int AS videos_total,
        (SELECT COUNT(*) FROM teachings WHERE status = 'processing')::int AS videos_processing,
        (SELECT COUNT(*) FROM teachings WHERE status = 'failed')::int AS videos_failed,
        (SELECT COUNT(*) FROM audio_sermons)::int AS audio_total,
        (SELECT COUNT(*) FROM series)::int AS series_total,
        (SELECT COALESCE(SUM(views_count), 0) FROM teachings)::bigint AS views_total,
        (SELECT COALESCE(SUM(downloads_count), 0) FROM teachings)::bigint AS downloads_total,
        (SELECT COALESCE(SUM(likes_count), 0) FROM teachings)::bigint AS likes_total,
        (SELECT COALESCE(SUM(plays_count), 0) FROM audio_sermons)::bigint AS audio_plays_total,
        (SELECT COUNT(*) FROM comments)::int AS comments_total,
        (SELECT COUNT(*) FROM comments WHERE created_at > NOW() - INTERVAL '7 days')::int AS comments_7d,
        (SELECT COUNT(*) FROM push_device_tokens WHERE is_active = true)::int AS devices_active
    `),
    pool.query(`
      SELECT status, COUNT(*)::int AS count FROM prayer_requests GROUP BY status
    `),
    pool.query(`
      SELECT * FROM teachings WHERE status = 'completed'
      ORDER BY views_count DESC, likes_count DESC LIMIT 5
    `),
    pool.query(`
      SELECT id, title, plays_count FROM audio_sermons
      ORDER BY plays_count DESC LIMIT 5
    `),
    pool.query(`
      SELECT to_char(day, 'YYYY-MM-DD') AS day,
             (SELECT COUNT(*) FROM users u
               WHERE u.created_at >= day AND u.created_at < day + INTERVAL '1 day')::int AS users
      FROM generate_series(date_trunc('day', NOW()) - INTERVAL '13 days', date_trunc('day', NOW()), INTERVAL '1 day') AS day
      ORDER BY day
    `),
  ]);

  const totals = counts.rows[0];
  for (const key of ['views_total', 'downloads_total', 'likes_total', 'audio_plays_total']) {
    totals[key] = Number(totals[key]);
  }

  res.json({
    totals,
    prayers: Object.fromEntries(prayers.rows.map((row) => [row.status, row.count])),
    top_videos: topVideos.rows.map((row) => serializeTeaching(row, req)),
    top_audio: topAudio.rows,
    signups_14d: growth.rows,
    generated_at: new Date().toISOString(),
  });
};

exports.listUsers = async (req, res) => {
  const { limit, offset } = pagination(req.query, { defaultLimit: 50, maxLimit: 100 });
  const users = await User.list({ search: searchTerm(req.query.q), limit, offset });
  res.json(users.map((user) => serializeUser(user, req)));
};

exports.setUserRole = async (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'Huwezi kubadili role yako mwenyewe' });
  }
  const user = await User.setRole(req.params.id, req.body.role);
  if (!user) return res.status(404).json({ error: 'Mtumiaji hajapatikana' });
  return res.json(serializeUser(user, req));
};

// Admin creates an account (e.g. a new moderator) with a starting password.
exports.createUser = async (req, res) => {
  if (await User.findByEmail(req.body.email)) {
    return res.status(409).json({ error: 'Email hii tayari imesajiliwa' });
  }
  const passwordHash = await bcrypt.hash(req.body.password, 10);
  const user = await User.create({
    email: req.body.email,
    passwordHash,
    fullName: req.body.fullName,
    role: req.body.role,
  });
  return res.status(201).json(serializeUser(user, req));
};

// Recent comments across all videos, for moderation (admins + moderators).
exports.listComments = async (req, res) => {
  const { limit, offset } = pagination(req.query, { defaultLimit: 50, maxLimit: 100 });
  const search = searchTerm(req.query.q);
  const { rows } = await pool.query(
    `SELECT c.id, c.content, c.created_at, c.edited_at, c.is_pinned, c.likes_count,
            c.parent_id, c.teaching_id,
            t.title AS teaching_title,
            u.id AS user_id, u.full_name AS user_name, u.email AS user_email, u.role AS user_role
     FROM comments c
     JOIN users u ON u.id = c.user_id
     JOIN teachings t ON t.id = c.teaching_id
     WHERE ($1::text IS NULL OR c.content ILIKE $1 OR u.full_name ILIKE $1 OR t.title ILIKE $1)
     ORDER BY c.created_at DESC
     LIMIT $2 OFFSET $3`,
    [search, limit, offset],
  );
  res.json(rows);
};

// Send a push + in-app notification to everyone.
exports.broadcast = async (req, res) => {
  const notification = await Notification.create({
    type: 'announcement',
    title: req.body.title,
    body: req.body.body,
    url: req.body.url || null,
    dedupeKey: `announcement:${Date.now()}:${req.user.id}`,
  });
  if (notification) emitNotificationChanged('created', notification);
  res.status(201).json(notification);
};
