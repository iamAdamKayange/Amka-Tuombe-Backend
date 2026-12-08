const AudioSermon = require('../models/AudioSermon');
const Notification = require('../models/Notification');
const Series = require('../models/Series');
const { schemas } = require('../middleware/validate');
const { deleteFile, extractCloudinaryPublicId } = require('../services/cloudinaryService');
const { uploadAudio, uploadImage, deleteObject, extractR2Key } = require('../services/r2Service');
const { toStoredMedia } = require('../services/mediaUrl');
const { serializeAudio } = require('../services/serializers');
const { emitMediaChanged, emitNotificationChanged } = require('../services/realtimeService');
const { pagination, searchTerm, isUuid } = require('../utils/helpers');
const fsp = require('fs').promises;

async function cleanup(files) {
  await Promise.all(files.filter(Boolean).map((file) => fsp.unlink(file.path).catch(() => {})));
}

exports.getAllAudio = async (req, res) => {
  const { limit, offset } = pagination(req.query, { defaultLimit: 20, maxLimit: 50 });
  const audio = await AudioSermon.findAll({
    limit,
    offset,
    seriesId: isUuid(req.query.series) ? req.query.series : null,
    search: searchTerm(req.query.q),
  });
  res.json(audio.map((item) => serializeAudio(item, req)));
};

exports.getAudioById = async (req, res) => {
  const audio = await AudioSermon.findById(req.params.id);
  if (!audio) return res.status(404).json({ error: 'Audio haijapatikana' });
  await AudioSermon.incrementPlays(req.params.id);
  res.json(serializeAudio(audio, req));
};

exports.createAudio = async (req, res) => {
  const audioFile = req.file || req.files?.audio?.[0];
  const coverFile = req.files?.cover?.[0] || null;

  if (!audioFile) {
    await cleanup([coverFile]);
    return res.status(400).json({ error: 'Faili la audio linahitajika' });
  }
  if (!(audioFile.mimetype || '').startsWith('audio/')) {
    await cleanup([audioFile, coverFile]);
    return res.status(400).json({ error: 'Faili la audio si sahihi' });
  }

  const { error, value } = schemas.createAudio.validate(req.body || {}, { stripUnknown: true });
  if (error) {
    await cleanup([audioFile, coverFile]);
    return res.status(400).json({ error: error.details[0].message });
  }
  if (value.seriesId && !(await Series.findById(value.seriesId))) {
    await cleanup([audioFile, coverFile]);
    return res.status(400).json({ error: 'Series haijapatikana' });
  }

  let result;
  let coverResult = null;
  try {
    result = await uploadAudio(audioFile.path, {
      title: value.title,
      originalName: audioFile.originalname,
      contentType: audioFile.mimetype,
    });
    if (coverFile) {
      coverResult = await uploadImage(coverFile.path, {
        title: `${value.title} cover`,
        originalName: coverFile.originalname,
        contentType: coverFile.mimetype,
      });
    }
  } finally {
    await cleanup([audioFile, coverFile]);
  }

  const audio = await AudioSermon.create({
    title: value.title,
    description: value.description,
    audioUrl: result.key,
    duration: value.duration || '',
    thumbnail: coverResult?.key || toStoredMedia(value.thumbnail) || null,
    createdBy: req.user.id,
    cloudinaryPublicId: result.key,
    seriesId: value.seriesId || null,
  });
  const full = await AudioSermon.findById(audio.id);
  const serialized = serializeAudio(full || audio, req);

  const notification = await Notification.create({
    type: 'audio',
    title: 'Audio mpya imewekwa',
    body: audio.title,
    url: audio.audio_url,
    mediaId: audio.id,
    dedupeKey: `audio:${audio.id}`,
  }).catch((err) => {
    console.error('Create audio notification error:', err.message);
    return null;
  });

  if (notification) emitNotificationChanged('created', notification);
  emitMediaChanged('created', 'audio', serialized);
  return res.status(201).json(serialized);
};

exports.updateAudio = async (req, res) => {
  const current = await AudioSermon.findById(req.params.id);
  if (!current) return res.status(404).json({ error: 'Audio haijapatikana' });
  if (req.body.seriesId && !(await Series.findById(req.body.seriesId))) {
    return res.status(400).json({ error: 'Series haijapatikana' });
  }

  const audio = await AudioSermon.update(req.params.id, {
    title: req.body.title,
    description: req.body.description,
    thumbnail: req.body.thumbnail !== undefined ? toStoredMedia(req.body.thumbnail) : current.thumbnail,
    duration: req.body.duration !== undefined ? req.body.duration : current.duration,
    seriesId: req.body.seriesId === '' ? null : req.body.seriesId,
  });
  const serialized = serializeAudio(await AudioSermon.findById(audio.id), req);
  emitMediaChanged('updated', 'audio', serialized);
  return res.json(serialized);
};

exports.deleteAudio = async (req, res) => {
  const audio = await AudioSermon.deleteById(req.params.id);
  if (!audio) return res.status(404).json({ error: 'Audio haijapatikana' });

  const r2Key = extractR2Key(audio.cloudinary_public_id) || extractR2Key(audio.audio_url);
  if (r2Key) {
    await deleteObject(r2Key);
  } else {
    const publicId = audio.cloudinary_public_id || extractCloudinaryPublicId(audio.audio_url);
    if (publicId) await deleteFile(publicId);
  }

  const coverR2Key = extractR2Key(audio.thumbnail);
  if (coverR2Key) {
    await deleteObject(coverR2Key);
  } else {
    const coverPublicId = extractCloudinaryPublicId(audio.thumbnail);
    if (coverPublicId) await deleteFile(coverPublicId, 'image');
  }

  emitMediaChanged('deleted', 'audio', { id: audio.id });
  return res.json({ message: 'Audio imefutwa', id: audio.id });
};
