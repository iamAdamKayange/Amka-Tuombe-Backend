// Media values in the database are stored as R2 keys (e.g. "audio/123_x.mp3")
// or as full external URLs (Cloudflare Stream, YouTube, legacy Cloudinary).
// The API turns keys into URLs for the *current* host/CDN at response time,
// so changing servers (Render -> Hetzner) or domains never breaks old media.

const R2_ROUTE_PREFIX = /^https?:\/\/[^/]+\/api\/media\/r2\//i;
const R2_KEY = /^(audio|videos|images)\//;

function trimSlash(value) {
  return (value || '').toString().trim().replace(/\/+$/, '');
}

function publicBaseUrl(req) {
  const configured = trimSlash(process.env.PUBLIC_BASE_URL);
  if (configured) return configured;
  if (req && typeof req.get === 'function') {
    return `${req.protocol}://${req.get('host')}`;
  }
  return '';
}

function safeDecode(value) {
  try {
    return decodeURI(value);
  } catch (_) {
    return value;
  }
}

// Returns the R2 key if the value points at our own R2 media, else null.
function mediaKeyFrom(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (R2_KEY.test(trimmed)) return trimmed;
  if (R2_ROUTE_PREFIX.test(trimmed)) {
    return safeDecode(trimmed.replace(R2_ROUTE_PREFIX, '').split('?')[0]);
  }
  return null;
}

// What we store in the DB for a media value coming from a client.
function toStoredMedia(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return mediaKeyFrom(value) || value.toString().trim();
}

// What we send to clients.
function resolveMediaUrl(value, req) {
  if (value === undefined || value === null || value === '') return value ?? null;
  const key = mediaKeyFrom(value);
  if (!key) return value;

  const cdn = trimSlash(process.env.R2_PUBLIC_URL || process.env.R2_PUBLIC_BASE_URL);
  if (cdn) return `${cdn}/${encodeURI(key)}`;
  return `${publicBaseUrl(req)}/api/media/r2/${encodeURI(key)}`;
}

module.exports = {
  mediaKeyFrom,
  toStoredMedia,
  resolveMediaUrl,
  publicBaseUrl,
};
