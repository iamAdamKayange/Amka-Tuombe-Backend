const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const multer = require('multer');
const pool = require('./config/db');
const { apiLimiter } = require('./middleware/rateLimiter');
const { streamWebhook } = require('./controllers/teachingController');
const pkg = require('./package.json');

const isProduction = process.env.NODE_ENV === 'production';

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Mobile apps send no Origin header, so they are always allowed.
function corsOrigin(origin, callback) {
  if (!origin || !isProduction || allowedOrigins.length === 0) return callback(null, true);
  if (allowedOrigins.includes(origin)) return callback(null, true);
  return callback(null, false);
}

const app = express();

// One reverse proxy (Caddy) sits in front on Hetzner.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
app.use(cors({ origin: corsOrigin, credentials: true }));

// Webhooks need the raw body for signature checks: mount before express.json.
app.post(
  '/api/webhooks/cloudflare-stream',
  express.raw({ type: '*/*', limit: '1mb' }),
  streamWebhook,
);

app.use(express.json({ limit: process.env.JSON_LIMIT || '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get('/', (req, res) => {
  res.json({ message: 'AmkaTuombe API running', status: 'ok', version: pkg.version });
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected', version: pkg.version, uptime: Math.round(process.uptime()) });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

// Share pages + Android App Links (outside /api, not rate limited).
app.use('/', require('./routes/shareRoutes'));

// Media streaming is NOT behind the API limiter: video seeking makes many
// range requests and must never get 429.
app.use('/api/media', require('./routes/mediaRoutes'));

app.use('/api/', apiLimiter);

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/teachings', require('./routes/teachingRoutes'));
app.use('/api/audio', require('./routes/audioRoutes'));
app.use('/api/series', require('./routes/seriesRoutes'));
app.use('/api/search', require('./routes/searchRoutes'));
app.use('/api/me', require('./routes/meRoutes'));
app.use('/api/live', require('./routes/liveRoutes'));
app.use('/api/daily-verse', require('./routes/dailyVerseRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/prayers', require('./routes/prayerRoutes'));
app.use('/api/upload', require('./routes/uploadRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));

app.use((req, res) => {
  res.status(404).json({ error: 'Route haijapatikana' });
});

// Express 5 forwards rejected promises from async handlers here.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';

  if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Faili ni kubwa mno' : 'Faili halikupokelewa vizuri';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'JSON si sahihi';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Ombi ni kubwa mno';
  } else if (err.code === '22P02') {
    status = 400;
    message = 'Data si sahihi';
  } else if (err.code === '23503') {
    status = 400;
    message = 'Kipengele kinachohusika hakipo';
  }

  if (status >= 500) {
    console.error('Unhandled error:', {
      message: err.message,
      stack: isProduction ? undefined : err.stack,
      path: req.originalUrl,
      method: req.method,
    });
    if (isProduction) message = 'Hitilafu ya server, jaribu tena baadaye';
  }

  return res.status(status).json({ error: message });
});

module.exports = app;
