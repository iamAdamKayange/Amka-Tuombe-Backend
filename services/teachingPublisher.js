// Publishing a video: mark it ready, notify everyone once, prepare MP4 download.
const Teaching = require('../models/Teaching');
const Notification = require('../models/Notification');
const streamService = require('./streamService');
const { serializeTeaching } = require('./serializers');
const { emitMediaChanged, emitNotificationChanged } = require('./realtimeService');

async function announce(teaching) {
  const claimed = await Teaching.markAnnounced(teaching.id);
  if (!claimed) return; // already announced

  const notification = await Notification.create({
    type: 'video',
    title: 'Video mpya imewekwa',
    body: claimed.title,
    url: claimed.url || claimed.video_url || null,
    mediaId: claimed.id,
    dedupeKey: `video:${claimed.id}`,
  }).catch((error) => {
    console.error('Create video notification error:', error.message);
    return null;
  });

  if (notification) emitNotificationChanged('created', notification);
  emitMediaChanged('created', 'video', serializeTeaching(claimed));
}

async function prepareDownload(teaching) {
  if (!teaching.stream_uid || teaching.download_url || !streamService.isConfigured()) return null;
  try {
    const download = await streamService.ensureDownload(teaching.stream_uid);
    if (download?.status === 'ready' && download.url) {
      await Teaching.setDownloadUrl(teaching.id, download.url);
      return download.url;
    }
  } catch (error) {
    console.error('Stream download prepare error:', error.response?.data || error.message);
  }
  return null;
}

async function publish(teaching) {
  const completed = teaching.status === 'completed'
    ? teaching
    : await Teaching.setStatus(teaching.id, 'completed');
  await announce(completed);
  prepareDownload(completed).catch(() => {});
  return completed;
}

// Called for each processing video: publishes it when Cloudflare is done.
async function checkStreamTeaching(teaching) {
  const video = await streamService.getVideo(teaching.stream_uid);
  if (!video) return teaching;

  if (video.readyToStream) {
    return publish(teaching);
  }
  if (video.status?.state === 'error') {
    console.error(`Stream processing failed for ${teaching.id}:`, video.status?.errorReasonText);
    return Teaching.setStatus(teaching.id, 'failed');
  }
  return teaching;
}

module.exports = { announce, publish, prepareDownload, checkStreamTeaching };
