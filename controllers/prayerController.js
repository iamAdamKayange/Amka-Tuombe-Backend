const PrayerRequest = require('../models/PrayerRequest');
const { emitPrayerChanged, emitToUser } = require('../services/realtimeService');
const { sendPushToAdmins, sendPushToUser } = require('../services/pushNotificationService');
const { sendMail } = require('../services/emailService');

const STATUS_MESSAGES = {
  praying: 'Ombi lako linaombewa sasa hivi. Mungu akubariki.',
  done: 'Ombi lako limeombewa. Endelea kuamini, Mungu yu mwaminifu.',
};

exports.createPrayerRequest = async (req, res) => {
  const user = req.user;
  const fullName = req.body.fullName || req.body.full_name || user?.full_name || 'Mgeni';
  const prayer = await PrayerRequest.create({
    fullName,
    phone: req.body.phone || null,
    email: req.body.email || user?.email || null,
    message: req.body.message,
    userId: user?.id || null,
  });

  emitPrayerChanged('created', prayer);
  sendPushToAdmins({
    id: prayer.id,
    type: 'prayer',
    title: 'Ombi jipya limeingia',
    body: `${prayer.full_name}: ${prayer.message}`.slice(0, 180),
    media_id: prayer.id,
    url: 'admin_prayers',
  }).catch((error) => console.error('Prayer admin push error:', error.message));

  return res.status(201).json(prayer);
};

exports.getMyPrayerRequests = async (req, res) => {
  res.json(await PrayerRequest.findByUser(req.user.id, {
    limit: req.query.limit,
    offset: req.query.offset,
  }));
};

exports.getPrayerRequests = async (req, res) => {
  res.json(await PrayerRequest.findAll({
    status: ['new', 'praying', 'done'].includes(req.query.status) ? req.query.status : null,
    limit: req.query.limit,
    offset: req.query.offset,
  }));
};

const STATUS_LABELS = { new: 'Limepokelewa', praying: 'Linaombewa', done: 'Limeombewa' };

function feedbackEmail(prayer, statusMessage, reply) {
  const name = prayer.full_name && prayer.full_name !== 'Mgeni' ? prayer.full_name : '';
  const lines = [
    name ? `Shalom ${name},` : 'Shalom,',
    '',
    statusMessage || `Hali ya ombi lako: ${STATUS_LABELS[prayer.status] || prayer.status}.`,
  ];
  if (reply) lines.push('', 'Ujumbe kutoka kwa Mwalimu Ayubu Mwafyela:', reply);
  lines.push('', 'Ombi lako:', `"${prayer.message.slice(0, 500)}"`, '', 'Mungu akubariki,', 'AmkaTuombe TV');
  return lines.join('\n');
}

/*
 * Feedback to the person who asked. Sent only when something changed:
 *  - in-app (socket) update to "Maombi yangu" when they have an account,
 *  - push notification to their phones,
 *  - email when they left one (works for guests too).
 */
async function deliverPrayerFeedback(prayer) {
  const statusChanged = prayer.old_status !== prayer.status;
  const replyChanged = Boolean(prayer.admin_reply) && prayer.admin_reply !== prayer.old_reply;
  if (!statusChanged && !replyChanged) return { push: false, email: false };

  const statusMessage = statusChanged ? STATUS_MESSAGES[prayer.status] : null;
  const reply = replyChanged ? prayer.admin_reply : null;
  const body = reply ? `Mwalimu amekujibu: ${reply}` : statusMessage;
  const delivered = { push: false, email: false };
  if (!body) return delivered;

  if (prayer.user_id) {
    emitToUser(prayer.user_id, 'my-prayer:changed', {
      id: prayer.id,
      status: prayer.status,
      admin_reply: prayer.admin_reply,
      replied_at: prayer.replied_at,
    });
    delivered.push = true;
    sendPushToUser(prayer.user_id, {
      id: `${prayer.id}:${Date.now()}`,
      type: 'prayer',
      title: reply ? 'Jibu la ombi lako' : 'Ombi lako',
      body: body.slice(0, 220),
      media_id: prayer.id,
      url: 'my_prayers',
    }).catch((error) => console.error('Prayer user push error:', error.message));
  }

  const email = prayer.email || prayer.user_email;
  if (email) {
    delivered.email = true;
    sendMail({
      to: email,
      subject: reply ? 'Jibu la ombi lako - AmkaTuombe TV' : 'Habari za ombi lako - AmkaTuombe TV',
      text: feedbackEmail(prayer, statusMessage, reply),
    }).catch((error) => console.error('Prayer feedback email error:', error.message));
  }
  return delivered;
}

exports.updatePrayerStatus = async (req, res) => {
  const prayer = await PrayerRequest.updateStatus(req.params.id, req.body.status, req.body.reply);
  if (!prayer) return res.status(404).json({ error: 'Ombi halijapatikana' });

  const { old_status: _oldStatus, old_reply: _oldReply, ...clean } = prayer;
  emitPrayerChanged('updated', clean);
  const delivered = await deliverPrayerFeedback(prayer);

  return res.json({ ...clean, delivered });
};

exports.deletePrayerRequest = async (req, res) => {
  const prayer = await PrayerRequest.deleteById(req.params.id);
  if (!prayer) return res.status(404).json({ error: 'Ombi halijapatikana' });

  emitPrayerChanged('deleted', { id: prayer.id });
  return res.json({ message: 'Ombi limefutwa', id: prayer.id });
};
