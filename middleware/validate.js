const Joi = require('joi');

const uuid = Joi.string().guid();
const optionalUuid = Joi.alternatives().try(uuid, Joi.valid(null, ''));
const mediaRef = Joi.string().trim().max(2000); // URL or R2 key
const password = Joi.string().min(6).max(128);

const schemas = {
  register: Joi.object({
    email: Joi.string().trim().lowercase().email().max(320).required(),
    password: password.required(),
    fullName: Joi.string().trim().min(2).max(100).required(),
  }),

  login: Joi.object({
    email: Joi.string().trim().lowercase().email().max(320).required(),
    password: Joi.string().max(128).required(),
  }),

  updateProfile: Joi.object({
    fullName: Joi.string().trim().min(2).max(100),
    full_name: Joi.string().trim().min(2).max(100),
    email: Joi.string().trim().lowercase().email().max(320).required(),
  }).or('fullName', 'full_name'),

  forgotPassword: Joi.object({
    email: Joi.string().trim().lowercase().email().max(320).required(),
  }),

  resetPassword: Joi.object({
    email: Joi.string().trim().lowercase().email().max(320).required(),
    code: Joi.string().trim().pattern(/^\d{6}$/).required()
      .messages({ 'string.pattern.base': 'Code ni tarakimu 6' }),
    newPassword: password.required(),
  }),

  changePassword: Joi.object({
    currentPassword: Joi.string().max(128).required(),
    newPassword: password.required(),
  }),

  createTeaching: Joi.object({
    title: Joi.string().trim().min(3).max(200).required(),
    description: Joi.string().trim().max(5000).allow('').default(''),
    url: mediaRef.required(),
    thumbnail: mediaRef.allow('', null),
    duration: Joi.string().trim().max(20).allow('', null),
    cloudinaryPublicId: Joi.string().max(300).allow('', null),
    streamUid: Joi.string().trim().pattern(/^[a-fA-F0-9]{32}$/).allow('', null),
    seriesId: optionalUuid,
    isShort: Joi.boolean().default(false),
  }),

  updateMedia: Joi.object({
    title: Joi.string().trim().min(3).max(200).required(),
    description: Joi.string().trim().max(5000).allow('').default(''),
    thumbnail: mediaRef.allow('', null),
    duration: Joi.string().trim().max(20).allow('', null),
    seriesId: optionalUuid,
    isShort: Joi.boolean(),
  }),

  createAudio: Joi.object({
    title: Joi.string().trim().min(3).max(200).required(),
    description: Joi.string().trim().max(5000).allow('').default(''),
    authorName: Joi.string().trim().max(160).allow(''),
    duration: Joi.string().trim().max(20).allow(''),
    thumbnail: mediaRef.allow(''),
    seriesId: optionalUuid,
  }),

  comment: Joi.object({
    content: Joi.string().trim().min(1).max(500).required()
      .messages({
        'string.empty': 'Maoni yanahitajika',
        'any.required': 'Maoni yanahitajika',
        'string.max': 'Maoni hayawezi kuzidi herufi 500',
      }),
  }),

  prayer: Joi.object({
    message: Joi.string().trim().min(5).max(1500).required()
      .messages({
        'string.min': 'Andika ombi lako vizuri',
        'string.empty': 'Andika ombi lako vizuri',
        'any.required': 'Andika ombi lako vizuri',
        'string.max': 'Ombi ni refu sana',
      }),
    fullName: Joi.string().trim().max(160).allow(''),
    full_name: Joi.string().trim().max(160).allow(''),
    phone: Joi.string().trim().max(40).allow(''),
    email: Joi.string().trim().lowercase().email().max(320).allow(''),
  }),

  prayerStatus: Joi.object({
    status: Joi.string().valid('new', 'praying', 'done').required()
      .messages({ 'any.only': 'Status si sahihi', 'any.required': 'Status si sahihi' }),
    reply: Joi.string().trim().max(1000).allow('', null),
  }),

  startLive: Joi.object({
    title: Joi.string().trim().min(3).max(240).required(),
    streamUrl: Joi.string().trim().uri().max(2000).required(),
    streamUrlHd: Joi.string().trim().uri().max(2000).allow('', null),
  }),

  liveSchedule: Joi.object({
    title: Joi.string().trim().min(3).max(240).required(),
    description: Joi.string().trim().max(2000).allow('').default(''),
    startsAt: Joi.date().iso().required(),
    streamUrl: Joi.string().trim().uri().max(2000).allow('', null),
  }),

  series: Joi.object({
    title: Joi.string().trim().min(2).max(160).required(),
    description: Joi.string().trim().max(2000).allow('').default(''),
    thumbnail: mediaRef.allow('', null),
    sortOrder: Joi.number().integer().min(-1000).max(100000).default(0),
  }),

  dailyVerse: Joi.object({
    verseDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
      .messages({ 'string.pattern.base': 'Tarehe iwe YYYY-MM-DD' }),
    reference: Joi.string().trim().min(2).max(120).required(),
    text: Joi.string().trim().min(3).max(2000).required(),
  }),

  progress: Joi.object({
    mediaType: Joi.string().valid('video', 'audio').required(),
    mediaId: uuid.required(),
    position: Joi.number().min(0).max(24 * 3600).required(),
    duration: Joi.number().min(0).max(24 * 3600).default(0),
  }),

  adminCreateUser: Joi.object({
    email: Joi.string().trim().lowercase().email().max(320).required(),
    password: password.required(),
    fullName: Joi.string().trim().min(2).max(100).required(),
    role: Joi.string().valid('admin', 'moderator', 'user').default('user'),
  }),

  broadcast: Joi.object({
    title: Joi.string().trim().min(3).max(120).required(),
    body: Joi.string().trim().min(3).max(500).required(),
    url: Joi.string().trim().uri().max(2000).allow('', null),
  }),

  userRole: Joi.object({
    role: Joi.string().valid('admin', 'moderator', 'user').required(),
  }),

  deviceToken: Joi.object({
    token: Joi.string().trim().min(10).max(4096).required(),
    platform: Joi.string().trim().max(30).allow('', null),
    installCutoffAt: Joi.alternatives().try(Joi.date().iso(), Joi.valid(null, '')),
  }),
};

// Validates req.body against a named schema, strips unknown fields and
// replaces req.body with the cleaned value.
function validateBody(name) {
  const schema = schemas[name];
  if (!schema) throw new Error(`Unknown validation schema: ${name}`);
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body || {}, {
      abortEarly: true,
      stripUnknown: true,
      convert: true,
    });
    if (error) return res.status(400).json({ error: error.details[0].message });
    req.body = value;
    return next();
  };
}

module.exports = { schemas, validateBody };
