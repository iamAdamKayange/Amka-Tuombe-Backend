const Notification = require('../models/Notification');
const PushDeviceToken = require('../models/PushDeviceToken');
const { serializeNotification } = require('../services/serializers');

exports.getNotifications = async (req, res) => {
  const since = req.query.since && !Number.isNaN(Date.parse(req.query.since))
    ? req.query.since
    : null;
  const notifications = await Notification.findRecent({ since, limit: req.query.limit });
  return res.json(notifications.map((item) => serializeNotification(item, req)));
};

exports.registerDeviceToken = async (req, res) => {
  const device = await PushDeviceToken.upsert({
    token: req.body.token,
    platform: req.body.platform || null,
    installCutoffAt: req.body.installCutoffAt || null,
    userId: req.user?.id || null,
  });
  return res.status(201).json({ ok: true, id: device.id });
};
