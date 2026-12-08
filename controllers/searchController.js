const Teaching = require('../models/Teaching');
const AudioSermon = require('../models/AudioSermon');
const Series = require('../models/Series');
const { serializeTeaching, serializeAudio, serializeSeries } = require('../services/serializers');
const { searchTerm, clampInt } = require('../utils/helpers');

exports.search = async (req, res) => {
  const term = searchTerm(req.query.q);
  if (!term || term.length < 4) {
    return res.json({ query: req.query.q || '', teachings: [], audio: [], series: [] });
  }

  const limit = clampInt(req.query.limit, { min: 1, max: 30, fallback: 20 });
  const [teachings, audio, series] = await Promise.all([
    Teaching.findAll({ search: term, limit, userId: req.user?.id || null }),
    AudioSermon.findAll({ search: term, limit }),
    Series.findAll({ search: term }),
  ]);

  res.json({
    query: req.query.q,
    teachings: teachings.map((item) => serializeTeaching(item, req)),
    audio: audio.map((item) => serializeAudio(item, req)),
    series: series.slice(0, 10).map((item) => serializeSeries(item, req)),
  });
};
