// Cloudflare Stream helpers: readiness checks, MP4 downloads, webhook auth.
const crypto = require('crypto');
const axios = require('axios');

const UID_RE = /(?:videodelivery\.net|cloudflarestream\.com)\/([a-fA-F0-9]{32})/;

function config() {
  return {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
  };
}

function isConfigured() {
  const { accountId, apiToken } = config();
  return Boolean(accountId && apiToken);
}

function extractUid(url) {
  if (!url || typeof url !== 'string') return null;
  return url.match(UID_RE)?.[1]?.toLowerCase() || null;
}

function api() {
  const { accountId, apiToken } = config();
  return axios.create({
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream`,
    headers: { Authorization: `Bearer ${apiToken}` },
    timeout: 15000,
  });
}

// Returns the Stream video object ({ readyToStream, status: { state }, duration, ... }).
async function getVideo(uid) {
  const { data } = await api().get(`/${uid}`);
  return data?.result || null;
}

// Asks Cloudflare to build an MP4 for offline download (idempotent).
// Returns { status: 'ready'|'inprogress'|'error', url, percentComplete }.
async function enableDownloads(uid) {
  const { data } = await api().post(`/${uid}/downloads`);
  return data?.result?.default || null;
}

async function getDownloads(uid) {
  const { data } = await api().get(`/${uid}/downloads`);
  return data?.result?.default || null;
}

async function ensureDownload(uid) {
  const existing = await getDownloads(uid).catch(() => null);
  if (existing) return existing;
  return enableDownloads(uid);
}

// Cloudflare signs webhooks as: Webhook-Signature: time=<unix>,sig1=<hex hmac>
// where sig1 = HMAC_SHA256(secret, `${time}.${rawBody}`).
function verifyWebhookSignature(rawBody, header, secret, toleranceSeconds = 300) {
  if (!secret || !header || !rawBody) return false;
  const parts = Object.fromEntries(
    header.split(',').map((part) => {
      const index = part.indexOf('=');
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
    }),
  );
  const time = Number(parts.time);
  if (!parts.sig1 || !Number.isFinite(time)) return false;
  if (Math.abs(Date.now() / 1000 - time) > toleranceSeconds) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parts.time}.${rawBody}`)
    .digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(parts.sig1, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  isConfigured,
  extractUid,
  getVideo,
  enableDownloads,
  getDownloads,
  ensureDownload,
  verifyWebhookSignature,
};
