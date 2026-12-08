// Background jobs that run inside the API process (one instance on Hetzner):
//  - YouTube live detection -> notification
//  - Cloudflare Stream: publish videos when processing finishes, build MP4s
//  - Live schedule reminders (15 min before)
//  - Daily verse push at DAILY_VERSE_HOUR (Africa/Nairobi)
const Notification = require('../models/Notification');
const Teaching = require('../models/Teaching');
const LiveSchedule = require('../models/LiveSchedule');
const DailyVerse = require('../models/DailyVerse');
const youtubeService = require('./youtubeService');
const streamService = require('./streamService');
const publisher = require('./teachingPublisher');
const { emitLiveChanged, emitNotificationChanged } = require('./realtimeService');
const { localDateParts } = require('../utils/helpers');

const timers = [];
const running = new Set();

function guard(name, job) {
  return async () => {
    if (running.has(name)) return;
    running.add(name);
    try {
      await job();
    } catch (error) {
      console.error(`Scheduler job ${name} failed:`, error.response?.data || error.message);
    } finally {
      running.delete(name);
    }
  };
}

async function checkYoutubeLive() {
  const youtubeLive = await youtubeService.getCurrentLive();
  if (!youtubeLive) return;

  const videoId = youtubeLive.videoId || youtubeLive.id || youtubeLive.title;
  const notification = await Notification.create({
    type: 'live',
    title: 'Live imeanza',
    body: youtubeLive.title || 'Mwl. Ayubu Mwafyela yuko live sasa',
    url: youtubeLive.stream_url || youtubeLive.url || null,
    mediaId: youtubeLive.videoId || youtubeLive.id || null,
    dedupeKey: `live:${videoId}`,
  });

  if (notification) {
    emitNotificationChanged('created', notification);
    emitLiveChanged('started', youtubeLive);
  }
}

async function processStreams() {
  if (!streamService.isConfigured()) return;

  const processing = await Teaching.findProcessingStreams(20);
  for (const teaching of processing) {
    await publisher.checkStreamTeaching(teaching).catch((error) => {
      console.error(`Stream check failed for ${teaching.id}:`, error.response?.data || error.message);
    });
  }

  const missingDownloads = await Teaching.findStreamsMissingDownloads(5);
  for (const teaching of missingDownloads) {
    await publisher.prepareDownload(teaching);
  }
}

async function sendLiveReminders() {
  const due = await LiveSchedule.claimDueReminders(
    Number(process.env.LIVE_REMINDER_MINUTES || 15),
  );
  for (const schedule of due) {
    const notification = await Notification.create({
      type: 'live',
      title: 'Live inaanza hivi punde',
      body: schedule.title,
      url: schedule.stream_url || null,
      mediaId: schedule.id,
      dedupeKey: `live-reminder:${schedule.id}`,
    });
    if (notification) emitNotificationChanged('created', notification);
  }
}

async function sendDailyVerse() {
  const { date, hour } = localDateParts();
  if (hour < Number(process.env.DAILY_VERSE_HOUR || 6)) return;

  const verse = await DailyVerse.claimForNotification(date);
  if (!verse) return;

  const notification = await Notification.create({
    type: 'daily',
    title: `Neno la Leo: ${verse.reference}`,
    body: verse.text.slice(0, 180),
    mediaId: verse.id,
    dedupeKey: `daily:${date}`,
  });
  if (notification) emitNotificationChanged('created', notification);
}

function every(ms, name, job) {
  const run = guard(name, job);
  run();
  const timer = setInterval(run, ms);
  if (timer.unref) timer.unref();
  timers.push(timer);
}

function startScheduler() {
  if (timers.length > 0 || process.env.DISABLE_SCHEDULER === 'true') return;

  const liveInterval = Math.max(Number(process.env.LIVE_MONITOR_INTERVAL_MS) || 60_000, 30_000);
  every(liveInterval, 'youtube-live', checkYoutubeLive);
  every(60_000, 'stream-processing', processStreams);
  every(60_000, 'live-reminders', sendLiveReminders);
  every(5 * 60_000, 'daily-verse', sendDailyVerse);
}

function stopScheduler() {
  while (timers.length > 0) clearInterval(timers.pop());
}

module.exports = {
  startScheduler,
  stopScheduler,
  jobs: { checkYoutubeLive, processStreams, sendLiveReminders, sendDailyVerse },
};
