require('dotenv').config({ quiet: true });

const http = require('http');
const { Server } = require('socket.io');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET haipo kwenye .env. Server haitaanza.');
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('Onyo: JWT_SECRET ni fupi (chini ya herufi 32). Badilisha iwe ndefu zaidi ukipata nafasi.');
}

const app = require('./app');
const pool = require('./config/db');
const migrate = require('./db/migrate');
const { initRealtime } = require('./services/realtimeService');
const { startScheduler, stopScheduler } = require('./services/schedulerService');

const PORT = Number(process.env.PORT) || 5000;
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);

let server;

async function start() {
  await migrate();
  server = http.createServer(app);

  const io = new Server(server, {
    cors: {
      origin: allowedOrigins.length > 0 ? allowedOrigins : true,
      credentials: true,
    },
  });
  initRealtime(io);
  startScheduler();

  server.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

start().catch(async (error) => {
  console.error('Server startup failed:', error);
  await pool.end().catch(() => {});
  process.exit(1);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully`);
  stopScheduler();
  const force = setTimeout(() => process.exit(1), 15000);
  force.unref();
  if (!server) {
    await pool.end().catch(() => {});
    process.exit(0);
  }
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});
