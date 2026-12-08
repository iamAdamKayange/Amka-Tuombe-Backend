const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

// router.param handler: unknown/invalid ids become a clean 404 instead of a
// Postgres "invalid input syntax for type uuid" 500.
function uuidParam(req, res, next, value) {
  if (!isUuid(value)) return res.status(404).json({ error: 'Haijapatikana' });
  return next();
}

function clampInt(value, { min, max, fallback }) {
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function pagination(query, { defaultLimit = 20, maxLimit = 50 } = {}) {
  const limit = clampInt(query.limit, { min: 1, max: maxLimit, fallback: defaultLimit });
  const page = clampInt(query.page, { min: 1, max: 100000, fallback: 1 });
  const explicitOffset = query.offset !== undefined
    ? clampInt(query.offset, { min: 0, max: 10_000_000, fallback: 0 })
    : null;
  return { limit, page, offset: explicitOffset ?? (page - 1) * limit };
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function searchTerm(value) {
  const text = (value || '').toString().trim().slice(0, 100);
  return text ? `%${escapeLike(text)}%` : null;
}

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Africa/Nairobi';

// "YYYY-MM-DD" and hour (0-23) in the app's timezone.
function localDateParts(date = new Date(), timeZone = APP_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
  };
}

function escapeHtml(value) {
  return (value ?? '')
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  isUuid,
  uuidParam,
  clampInt,
  pagination,
  searchTerm,
  localDateParts,
  escapeHtml,
  APP_TIMEZONE,
};
