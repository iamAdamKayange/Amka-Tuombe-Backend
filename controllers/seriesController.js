const Series = require('../models/Series');
const Teaching = require('../models/Teaching');
const AudioSermon = require('../models/AudioSermon');
const { toStoredMedia } = require('../services/mediaUrl');
const { serializeSeries, serializeTeaching, serializeAudio } = require('../services/serializers');
const { emitMediaChanged } = require('../services/realtimeService');
const { searchTerm } = require('../utils/helpers');

exports.list = async (req, res) => {
  const series = await Series.findAll({ search: searchTerm(req.query.q) });
  res.json(series.map((item) => serializeSeries(item, req)));
};

exports.get = async (req, res) => {
  const series = await Series.findById(req.params.id);
  if (!series) return res.status(404).json({ error: 'Series haijapatikana' });

  const [teachings, audio] = await Promise.all([
    Teaching.findAll({ seriesId: series.id, userId: req.user?.id || null, limit: 100 }),
    AudioSermon.findAll({ seriesId: series.id, limit: 100 }),
  ]);
  return res.json({
    ...serializeSeries(series, req),
    teachings: teachings.map((item) => serializeTeaching(item, req)),
    audio: audio.map((item) => serializeAudio(item, req)),
  });
};

exports.create = async (req, res) => {
  const series = await Series.create({
    ...req.body,
    thumbnail: toStoredMedia(req.body.thumbnail),
    createdBy: req.user.id,
  });
  emitMediaChanged('created', 'series', series);
  res.status(201).json(serializeSeries(await Series.findById(series.id), req));
};

exports.update = async (req, res) => {
  const series = await Series.update(req.params.id, {
    ...req.body,
    thumbnail: toStoredMedia(req.body.thumbnail),
  });
  if (!series) return res.status(404).json({ error: 'Series haijapatikana' });
  emitMediaChanged('updated', 'series', series);
  return res.json(serializeSeries(await Series.findById(series.id), req));
};

exports.remove = async (req, res) => {
  const series = await Series.deleteById(req.params.id);
  if (!series) return res.status(404).json({ error: 'Series haijapatikana' });
  emitMediaChanged('deleted', 'series', { id: series.id });
  return res.json({ message: 'Series imefutwa (video zake zimebaki)', id: series.id });
};
