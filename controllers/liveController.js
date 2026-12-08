const LiveSession = require('../models/LiveSession');
const LiveSchedule = require('../models/LiveSchedule');
const Notification = require('../models/Notification');
const { emitLiveChanged, emitNotificationChanged } = require('../services/realtimeService');
const youtubeService = require('../services/youtubeService');

// Read-only: notifications for YouTube lives are created by the scheduler.
exports.getCurrentLive = async (req, res) => {
  const audioStreamUrl = process.env.LIVE_AUDIO_STREAM_URL || null;
  const youtubeLive = await youtubeService.getCurrentLive().catch(() => null);
  if (youtubeLive) {
    return res.json({ isActive: true, source: 'youtube', audioStreamUrl, live: youtubeLive });
  }

  const live = await LiveSession.getActive();
  const upcoming = await LiveSchedule.upcoming(1);
  if (!live) return res.json({ isActive: false, next: upcoming[0] || null });
  return res.json({ isActive: true, source: 'manual', audioStreamUrl, live });
};

exports.startLive = async (req, res) => {
  const { title, streamUrl, streamUrlHd } = req.body;
  const session = await LiveSession.create({ title, streamUrl, streamUrlHd });
  const notification = await Notification.create({
    type: 'live',
    title: 'Live imeanza',
    body: session.title,
    url: session.stream_url,
    mediaId: session.id,
    dedupeKey: `manual-live:${session.id}`,
  }).catch((error) => {
    console.error('Create manual live notification error:', error.message);
    return null;
  });

  if (notification) emitNotificationChanged('created', notification);
  emitLiveChanged('started', session);
  return res.status(201).json(session);
};

exports.endLive = async (req, res) => {
  const active = await LiveSession.getActive();
  if (!active) return res.status(404).json({ error: 'Hakuna live inayoendelea' });

  const ended = await LiveSession.endSession(active.id);
  emitLiveChanged('ended', ended);
  return res.json(ended);
};

exports.getSchedule = async (req, res) => {
  res.json(await LiveSchedule.upcoming(20));
};

exports.createSchedule = async (req, res) => {
  const schedule = await LiveSchedule.create({ ...req.body, createdBy: req.user.id });
  emitLiveChanged('scheduled', schedule);
  res.status(201).json(schedule);
};

exports.updateSchedule = async (req, res) => {
  const schedule = await LiveSchedule.update(req.params.id, req.body);
  if (!schedule) return res.status(404).json({ error: 'Ratiba haijapatikana' });
  emitLiveChanged('scheduled', schedule);
  return res.json(schedule);
};

exports.deleteSchedule = async (req, res) => {
  const schedule = await LiveSchedule.deleteById(req.params.id);
  if (!schedule) return res.status(404).json({ error: 'Ratiba haijapatikana' });
  emitLiveChanged('unscheduled', schedule);
  return res.json({ message: 'Ratiba imefutwa', id: schedule.id });
};
