const WatchProgress = require('../models/WatchProgress');
const { serializeTeaching, serializeAudio } = require('../services/serializers');
const { clampInt, isUuid } = require('../utils/helpers');

exports.list = async (req, res) => {
  const limit = clampInt(req.query.limit, { min: 1, max: 30, fallback: 10 });
  const rows = await WatchProgress.continueList(req.user.id, limit);
  res.json(rows.map((row) => ({
    media_type: row.media_type,
    media_id: row.media_id,
    position_seconds: row.position_seconds,
    duration_seconds: row.duration_seconds,
    updated_at: row.updated_at,
    item: row.media_type === 'video'
      ? serializeTeaching(row.item, req)
      : serializeAudio(row.item, req),
  })));
};

exports.get = async (req, res) => {
  const { mediaType, mediaId } = req.params;
  if (!['video', 'audio'].includes(mediaType) || !isUuid(mediaId)) {
    return res.status(404).json({ error: 'Haijapatikana' });
  }
  const row = await WatchProgress.get(req.user.id, mediaType, mediaId);
  return res.json(row || { position_seconds: 0, duration_seconds: 0 });
};

exports.save = async (req, res) => {
  const row = await WatchProgress.upsert({ userId: req.user.id, ...req.body });
  res.json(row);
};

exports.remove = async (req, res) => {
  const { mediaType, mediaId } = req.params;
  if (['video', 'audio'].includes(mediaType) && isUuid(mediaId)) {
    await WatchProgress.remove(req.user.id, mediaType, mediaId);
  }
  res.json({ ok: true });
};
