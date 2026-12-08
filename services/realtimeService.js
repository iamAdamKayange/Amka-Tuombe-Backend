const { loadUserFromToken } = require('../middleware/auth');

let io;

// Sockets may send { auth: { token } }. Signed-in users join `user:<id>`;
// admins also join `admins`, which is the only room that sees prayer requests.
function initRealtime(socketServer) {
  io = socketServer;

  io.use(async (socket, next) => {
    socket.data.user = null;
    const token =
      socket.handshake.auth?.token ||
      (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    if (token) {
      try {
        socket.data.user = await loadUserFromToken(token);
      } catch (_) {
        socket.data.user = null;
      }
    }
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (user) {
      socket.join(`user:${user.id}`);
      if (user.role === 'admin') socket.join('admins');
      if (user.role === 'admin' || user.role === 'moderator') socket.join('staff');
    }
    socket.emit('connected', { ok: true, authenticated: Boolean(user) });
  });
}

function payload(action, item, extra = {}) {
  return {
    action,
    id: item?.id ?? null,
    item: item ?? null,
    at: new Date().toISOString(),
    ...extra,
  };
}

function emitMediaChanged(action, mediaType, item) {
  if (!io) return;
  io.emit('media:changed', payload(action, item, { mediaType }));
}

function emitLiveChanged(action, item = null) {
  if (!io) return;
  io.emit('live:changed', payload(action, item));
}

function emitNotificationChanged(action, item = null) {
  if (!io) return;
  io.emit('notification:changed', payload(action, item));
}

// Prayer requests contain personal data: admins only.
function emitPrayerChanged(action, item = null) {
  if (!io) return;
  io.to('admins').emit('prayer:changed', payload(action, item));
}

function emitToUser(userId, event, data) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(event, { ...data, at: new Date().toISOString() });
}

module.exports = {
  initRealtime,
  emitMediaChanged,
  emitLiveChanged,
  emitNotificationChanged,
  emitPrayerChanged,
  emitToUser,
};
