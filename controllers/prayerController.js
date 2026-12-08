const PrayerRequest = require('../models/PrayerRequest');
const { emitPrayerChanged, emitToUser } = require('../services/realtimeService');
const { sendPushToAdmins, sendPushToUser } = require('../services/pushNotificationService');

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

exports.updatePrayerStatus = async (req, res) => {
  const prayer = await PrayerRequest.updateStatus(req.params.id, req.body.status);
  if (!prayer) return res.status(404).json({ error: 'Ombi halijapatikana' });

  emitPrayerChanged('updated', prayer);

  // Let the person who asked know their request is being prayed for.
  const message = STATUS_MESSAGES[prayer.status];
  if (prayer.user_id && message) {
    emitToUser(prayer.user_id, 'my-prayer:changed', { id: prayer.id, status: prayer.status });
    sendPushToUser(prayer.user_id, {
      id: prayer.id,
      type: 'prayer',
      title: 'Ombi lako',
      body: message,
      media_id: prayer.id,
      url: 'my_prayers',
    }).catch((error) => console.error('Prayer user push error:', error.message));
  }

  return res.json(prayer);
};

exports.deletePrayerRequest = async (req, res) => {
  const prayer = await PrayerRequest.deleteById(req.params.id);
  if (!prayer) return res.status(404).json({ error: 'Ombi halijapatikana' });

  emitPrayerChanged('deleted', { id: prayer.id });
  return res.json({ message: 'Ombi limefutwa', id: prayer.id });
};
