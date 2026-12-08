const DailyVerse = require('../models/DailyVerse');
const { localDateParts, clampInt } = require('../utils/helpers');

exports.today = async (req, res) => {
  const { date } = localDateParts();
  const verse = await DailyVerse.forDate(date);
  if (!verse) return res.status(404).json({ error: 'Hakuna neno la siku bado' });
  return res.json({ ...verse, is_today: verse.verse_date === date });
};

exports.list = async (req, res) => {
  const limit = clampInt(req.query.limit, { min: 1, max: 200, fallback: 60 });
  const offset = clampInt(req.query.offset, { min: 0, max: 100000, fallback: 0 });
  res.json(await DailyVerse.list({ limit, offset }));
};

exports.upsert = async (req, res) => {
  const verse = await DailyVerse.upsert({ ...req.body, createdBy: req.user.id });
  res.status(201).json(verse);
};

exports.remove = async (req, res) => {
  const verse = await DailyVerse.deleteById(req.params.id);
  if (!verse) return res.status(404).json({ error: 'Neno halijapatikana' });
  return res.json({ message: 'Neno limefutwa', id: verse.id });
};
