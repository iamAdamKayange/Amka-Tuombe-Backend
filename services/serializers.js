const { resolveMediaUrl } = require('./mediaUrl');

function serializeTeaching(row, req) {
  if (!row) return row;
  const { comments, ...rest } = row;
  const out = {
    ...rest,
    url: resolveMediaUrl(row.url || row.video_url, req),
    video_url: resolveMediaUrl(row.video_url || row.url, req),
    thumbnail: resolveMediaUrl(row.thumbnail, req),
    download_url: resolveMediaUrl(row.download_url, req),
    is_liked: Boolean(row.is_liked),
    likes_count: Number(row.likes_count || 0),
    views_count: Number(row.views_count || 0),
    downloads_count: Number(row.downloads_count || 0),
  };
  if (comments !== undefined) out.comments = comments;
  return out;
}

function serializeAudio(row, req) {
  if (!row) return row;
  return {
    ...row,
    audio_url: resolveMediaUrl(row.audio_url, req),
    thumbnail: resolveMediaUrl(row.thumbnail, req),
    plays_count: Number(row.plays_count || 0),
  };
}

function serializeSeries(row, req) {
  if (!row) return row;
  return { ...row, thumbnail: resolveMediaUrl(row.thumbnail, req) };
}

function serializeUser(user, req) {
  if (!user) return user;
  const avatarUrl = resolveMediaUrl(user.avatar_url, req) || null;
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    full_name: user.full_name,
    role: user.role,
    avatarUrl,
    avatar_url: avatarUrl,
    createdAt: user.created_at,
  };
}

function serializeComment(row, req) {
  if (!row) return row;
  return {
    ...row,
    likes: Number(row.likes ?? row.likes_count ?? 0),
    is_liked: Boolean(row.is_liked),
    user_avatar_url: resolveMediaUrl(row.user_avatar_url, req) || null,
    replies: Array.isArray(row.replies)
      ? row.replies.map((reply) => serializeComment(reply, req))
      : undefined,
  };
}

function serializeNotification(row, req) {
  if (!row) return row;
  return { ...row, url: resolveMediaUrl(row.url, req) };
}

module.exports = {
  serializeTeaching,
  serializeAudio,
  serializeSeries,
  serializeUser,
  serializeComment,
  serializeNotification,
};
