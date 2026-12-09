const Teaching = require('../models/Teaching');
const Comment = require('../models/Comment');
const Series = require('../models/Series');
const streamService = require('../services/streamService');
const publisher = require('../services/teachingPublisher');
const { deleteFile, extractCloudinaryPublicId } = require('../services/cloudinaryService');
const { deleteObject, extractR2Key } = require('../services/r2Service');
const { toStoredMedia, resolveMediaUrl } = require('../services/mediaUrl');
const { serializeTeaching, serializeComment } = require('../services/serializers');
const { emitMediaChanged } = require('../services/realtimeService');
const { pagination, searchTerm, isUuid } = require('../utils/helpers');

function viewerId(req) {
  return req.user?.id || null;
}

async function assertSeries(seriesId, res) {
  if (!seriesId) return true;
  const series = await Series.findById(seriesId);
  if (!series) {
    res.status(400).json({ error: 'Series haijapatikana' });
    return false;
  }
  return true;
}

exports.getAllTeachings = async (req, res) => {
  const { limit, offset } = pagination(req.query, { defaultLimit: 20, maxLimit: 50 });
  const seriesId = isUuid(req.query.series) ? req.query.series : null;
  const teachings = await Teaching.findAll({
    limit,
    offset,
    userId: viewerId(req),
    seriesId,
    search: searchTerm(req.query.q),
    type: ['short', 'all'].includes(req.query.type) ? req.query.type : 'video',
  });
  res.json(teachings.map((teaching) => serializeTeaching(teaching, req)));
};

exports.getTeachingById = async (req, res) => {
  const teaching = await Teaching.findById(req.params.id, viewerId(req));
  if (!teaching) return res.status(404).json({ error: 'Video haijapatikana' });

  const isStaff = ['admin', 'moderator'].includes(req.user?.role);
  if (teaching.status !== 'completed' && !isStaff) {
    return res.status(404).json({ error: 'Video haijapatikana' });
  }

  const comments = await Comment.findByTeachingId(req.params.id, 1, 50, 'newest', viewerId(req));
  return res.json({
    ...serializeTeaching(teaching, req),
    comments: comments.map((comment) => serializeComment(comment, req)),
  });
};

exports.recordView = async (req, res) => {
  const views = await Teaching.incrementViews(req.params.id);
  if (views === null) return res.status(404).json({ error: 'Video haijapatikana' });
  return res.json({ views });
};

exports.getTeachingDownload = async (req, res) => {
  const teaching = await Teaching.findById(req.params.id);
  if (!teaching || teaching.status !== 'completed') {
    return res.status(404).json({ error: 'Video haijapatikana' });
  }

  const meta = {
    id: teaching.id,
    title: teaching.title,
    thumbnail: resolveMediaUrl(teaching.thumbnail, req),
    duration: teaching.duration,
  };

  let downloadUrl = teaching.download_url;
  if (!downloadUrl && teaching.stream_uid) {
    if (!streamService.isConfigured()) {
      return res.status(409).json({ error: 'Download ya video hii haipatikani kwa sasa' });
    }
    try {
      const download = await streamService.ensureDownload(teaching.stream_uid);
      if (download?.status === 'ready' && download.url) {
        downloadUrl = download.url;
        await Teaching.setDownloadUrl(teaching.id, downloadUrl);
      } else {
        return res.status(202).json({
          ...meta,
          status: 'preparing',
          progress: Number(download?.percentComplete || 0),
          message: 'Video inaandaliwa kwa ajili ya kupakua. Jaribu tena baada ya dakika chache.',
        });
      }
    } catch (error) {
      console.error('Stream download error:', error.response?.data || error.message);
      return res.status(502).json({ error: 'Imeshindikana kuandaa download, jaribu tena baadaye' });
    }
  }

  if (!downloadUrl) {
    const source = teaching.url || teaching.video_url || '';
    if (/youtube\.com|youtu\.be/i.test(source)) {
      return res.status(409).json({ error: 'Video za YouTube haziwezi kupakuliwa ndani ya app' });
    }
    if (/\.m3u8(\?|$)/i.test(source)) {
      return res.status(409).json({ error: 'Download ya video hii haipatikani kwa sasa' });
    }
    downloadUrl = source;
  }

  if (!downloadUrl) return res.status(404).json({ error: 'Video haina link ya download' });

  await Teaching.incrementDownloads(teaching.id).catch(() => {});
  return res.json({ ...meta, status: 'ready', url: resolveMediaUrl(downloadUrl, req) });
};

exports.createTeaching = async (req, res) => {
  const body = req.body;
  if (!(await assertSeries(body.seriesId, res))) return undefined;

  const url = toStoredMedia(body.url);
  const streamUid = (body.streamUid || streamService.extractUid(url) || '').toLowerCase() || null;

  // Cloudflare Stream needs time to encode. Keep the video hidden until it can
  // actually play, then publish + notify from the scheduler/webhook.
  let status = 'completed';
  if (streamUid && streamService.isConfigured()) {
    const video = await streamService.getVideo(streamUid).catch(() => null);
    if (!video?.readyToStream) status = 'processing';
  }

  const teaching = await Teaching.create({
    title: body.title,
    description: body.description,
    url,
    thumbnail: toStoredMedia(body.thumbnail),
    duration: body.duration,
    cloudinaryPublicId: body.cloudinaryPublicId,
    streamUid,
    seriesId: body.seriesId || null,
    createdBy: req.user.id,
    status,
    isShort: body.isShort === true,
  });

  const result = status === 'completed' ? await publisher.publish(teaching) : teaching;
  return res.status(201).json(serializeTeaching(result, req));
};

exports.toggleLike = async (req, res) => {
  const teaching = await Teaching.findById(req.params.id);
  if (!teaching) return res.status(404).json({ error: 'Video haijapatikana' });

  const { liked, likesCount } = await Teaching.toggleLike(req.params.id, req.user.id);
  return res.json({ liked, likes_count: likesCount });
};

exports.updateTeaching = async (req, res) => {
  const current = await Teaching.findById(req.params.id);
  if (!current) return res.status(404).json({ error: 'Video haijapatikana' });
  if (!(await assertSeries(req.body.seriesId, res))) return undefined;

  const teaching = await Teaching.update(req.params.id, {
    title: req.body.title,
    description: req.body.description,
    thumbnail: req.body.thumbnail !== undefined ? toStoredMedia(req.body.thumbnail) : current.thumbnail,
    duration: req.body.duration !== undefined ? req.body.duration : current.duration,
    seriesId: req.body.seriesId === '' ? null : req.body.seriesId,
    isShort: req.body.isShort,
  });
  const serialized = serializeTeaching(teaching, req);
  emitMediaChanged('updated', 'video', serialized);
  return res.json(serialized);
};

exports.deleteTeaching = async (req, res) => {
  const teaching = await Teaching.deleteById(req.params.id);
  if (!teaching) return res.status(404).json({ error: 'Video haijapatikana' });

  const r2Key = extractR2Key(teaching.cloudinary_public_id) ||
    extractR2Key(teaching.url || teaching.video_url);
  if (r2Key) {
    await deleteObject(r2Key);
  } else {
    const publicId = teaching.cloudinary_public_id ||
      extractCloudinaryPublicId(teaching.url || teaching.video_url);
    if (publicId) await deleteFile(publicId);
  }

  const thumbKey = extractR2Key(teaching.thumbnail);
  if (thumbKey) await deleteObject(thumbKey);

  emitMediaChanged('deleted', 'video', { id: teaching.id });
  return res.json({ message: 'Video imefutwa', id: teaching.id });
};

// Admin list including processing/failed videos.
exports.getAdminTeachings = async (req, res) => {
  const { limit, offset } = pagination(req.query, { defaultLimit: 50, maxLimit: 100 });
  const teachings = await Teaching.findAllForAdmin({ limit, offset });
  res.json(teachings.map((teaching) => serializeTeaching(teaching, req)));
};

// Cloudflare Stream webhook: publishes a video as soon as it is ready.
exports.streamWebhook = async (req, res) => {
  const secret = process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET;
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!streamService.verifyWebhookSignature(raw, req.get('Webhook-Signature'), secret)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch (_) {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const uid = (event.uid || '').toLowerCase();
  const teaching = uid ? await Teaching.findByStreamUid(uid) : null;
  if (!teaching) return res.json({ ok: true, ignored: true });

  if (event.readyToStream) {
    await publisher.publish(teaching);
  } else if (event.status?.state === 'error') {
    await Teaching.setStatus(teaching.id, 'failed');
  }
  return res.json({ ok: true });
};
