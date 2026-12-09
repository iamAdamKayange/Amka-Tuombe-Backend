const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const migrate = require('../db/migrate');
const app = require('../app');
const emailService = require('../services/emailService');

// Real S3 client (so presigning works) with network calls stubbed.
jest.mock('../config/r2', () => {
  const { S3Client } = jest.requireActual('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto',
    endpoint: 'https://acc.r2.cloudflarestorage.com',
    forcePathStyle: true,
    credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  client.send = jest.fn();
  return client;
});
const r2 = require('../config/r2');

const migrationsDir = path.join(__dirname, '..', 'db', 'migrations');

async function resetDatabase() {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}

// Applies every migration before 012 by hand, so we can insert legacy data
// (absolute Render URLs, mixed-case emails) and watch 012 normalise it.
async function migrateUpToLegacy() {
  await pool.query(`CREATE TABLE schema_migrations (
    name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const name of files) {
    if (name >= '012') break;
    const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
      name,
      crypto.createHash('sha256').update(sql).digest('hex'),
    ]);
  }
}

let legacy = {};
let admin;
let user;

async function createUser({ email, role = 'user', password = 'secret123', fullName = 'Test User' }) {
  const hash = await bcrypt.hash(password, 4);
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING *`,
    [email, hash, fullName, role],
  );
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { ...rows[0], token: res.body.token, password };
}

beforeAll(async () => {
  await resetDatabase();
  await migrateUpToLegacy();

  const { rows: [legacyUser] } = await pool.query(
    `INSERT INTO users (email, password_hash, full_name, role, avatar_url)
     VALUES ('Mixed.Case@Example.com', $1, 'Legacy User', 'user',
             'https://amka-tuombe-backend-tv.onrender.com/api/media/r2/images/1_profile.jpg')
     RETURNING id`,
    [await bcrypt.hash('legacy123', 4)],
  );
  const { rows: [legacyAudio] } = await pool.query(
    `INSERT INTO audio_sermons (title, audio_url, thumbnail)
     VALUES ('Legacy audio',
             'https://amka-tuombe-backend-tv.onrender.com/api/media/r2/audio/1_legacy.mp3',
             'https://amka-tuombe-backend-tv.onrender.com/api/media/r2/images/1_cover.jpg')
     RETURNING id`,
  );
  const { rows: [legacyStream] } = await pool.query(
    `INSERT INTO teachings (title, url, video_url, status)
     VALUES ('Legacy stream video',
             'https://videodelivery.net/0123456789abcdef0123456789abcdef/manifest/video.m3u8',
             'https://videodelivery.net/0123456789abcdef0123456789abcdef/manifest/video.m3u8',
             'completed')
     RETURNING id`,
  );
  legacy = { userId: legacyUser.id, audioId: legacyAudio.id, streamId: legacyStream.id };

  await migrate();

  admin = await createUser({ email: 'admin@example.com', role: 'admin', fullName: 'Admin' });
  user = await createUser({ email: 'user@example.com', fullName: 'Juma' });
});

afterAll(async () => {
  await pool.end();
});

describe('migration 012', () => {
  test('rewrites old host URLs into portable R2 keys', async () => {
    const { rows: [audio] } = await pool.query('SELECT * FROM audio_sermons WHERE id = $1', [legacy.audioId]);
    expect(audio.audio_url).toBe('audio/1_legacy.mp3');
    expect(audio.thumbnail).toBe('images/1_cover.jpg');

    const { rows: [u] } = await pool.query('SELECT * FROM users WHERE id = $1', [legacy.userId]);
    expect(u.avatar_url).toBe('images/1_profile.jpg');
    expect(u.email).toBe('mixed.case@example.com');
  });

  test('extracts the Cloudflare Stream uid from old video URLs', async () => {
    const { rows: [t] } = await pool.query('SELECT * FROM teachings WHERE id = $1', [legacy.streamId]);
    expect(t.stream_uid).toBe('0123456789abcdef0123456789abcdef');
    expect(t.announced_at).not.toBeNull();
  });

  test('API serves legacy media from the new host', async () => {
    const res = await request(app).get(`/api/audio/${legacy.audioId}`);
    expect(res.status).toBe(200);
    expect(res.body.audio_url).toBe('https://api.example.test/api/media/r2/audio/1_legacy.mp3');
  });
});

describe('auth', () => {
  test('register lowercases email and login is case-insensitive', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ email: 'Neema@Example.COM', password: 'pass1234', fullName: 'Neema' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('neema@example.com');

    const dup = await request(app).post('/api/auth/register')
      .send({ email: 'neema@example.com', password: 'pass1234', fullName: 'Neema' });
    expect(dup.status).toBe(400);

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'NEEMA@example.com', password: 'pass1234' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
  });

  test('legacy mixed-case user can log in with any casing', async () => {
    const res = await request(app).post('/api/auth/login')
      .send({ email: 'mixed.case@EXAMPLE.com', password: 'legacy123' });
    expect(res.status).toBe(200);
  });

  test('wrong password and bad tokens give 401', async () => {
    const bad = await request(app).post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'nope-nope' });
    expect(bad.status).toBe(401);

    const garbage = await request(app).get('/api/auth/me').set('Authorization', 'Bearer abc.def.ghi');
    expect(garbage.status).toBe(401);
    expect(garbage.body.code).toBe('SESSION_EXPIRED');

    const none = await request(app).get('/api/auth/me');
    expect(none.status).toBe(401);
  });

  test('non-admin gets 403 on admin routes', async () => {
    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(403);
  });

  test('forgot + reset password revokes old sessions', async () => {
    const victim = await createUser({ email: 'reset@example.com', password: 'oldpass1' });

    emailService._sentInTests.length = 0;
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'RESET@example.com' });
    expect(forgot.status).toBe(200);
    const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    expect(unknown.body.message).toBe(forgot.body.message);

    expect(emailService._sentInTests).toHaveLength(1);
    const code = emailService._sentInTests[0].text.match(/(\d{6})/)[1];

    const wrong = await request(app).post('/api/auth/reset-password')
      .send({ email: 'reset@example.com', code: code === '000000' ? '111111' : '000000', newPassword: 'newpass1' });
    expect(wrong.status).toBe(400);

    const ok = await request(app).post('/api/auth/reset-password')
      .send({ email: 'reset@example.com', code, newPassword: 'newpass1' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();

    const reused = await request(app).post('/api/auth/reset-password')
      .send({ email: 'reset@example.com', code, newPassword: 'another1' });
    expect(reused.status).toBe(400);

    const oldSession = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${victim.token}`);
    expect(oldSession.status).toBe(401);

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'reset@example.com', password: 'newpass1' });
    expect(login.status).toBe(200);
  });

  test('change password needs the current password', async () => {
    const u = await createUser({ email: 'change@example.com', password: 'first111' });
    const wrong = await request(app).post('/api/auth/me/password')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ currentPassword: 'nope0000', newPassword: 'second22' });
    expect(wrong.status).toBe(400);

    const ok = await request(app).post('/api/auth/me/password')
      .set('Authorization', `Bearer ${u.token}`)
      .send({ currentPassword: 'first111', newPassword: 'second22' });
    expect(ok.status).toBe(200);
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ok.body.token}`);
    expect(me.status).toBe(200);
  });
});

describe('teachings, series, likes, comments', () => {
  let seriesId;
  let teachingId;

  test('admin creates a series and an R2 video; URL is stored as a key', async () => {
    const s = await request(app).post('/api/series')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Maombi ya Asubuhi', description: 'Mfululizo' });
    expect(s.status).toBe(201);
    seriesId = s.body.id;

    const t = await request(app).post('/api/teachings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Imani Inayoshinda',
        description: 'Fundisho kuhusu imani',
        url: 'https://old-host.onrender.com/api/media/r2/videos/99_imani.mp4',
        duration: '45:10',
        seriesId,
        unknownField: 'ignored',
      });
    expect(t.status).toBe(201);
    expect(t.body.status).toBe('completed');
    expect(t.body.url).toBe('https://api.example.test/api/media/r2/videos/99_imani.mp4');
    teachingId = t.body.id;

    const { rows: [row] } = await pool.query('SELECT url, series_id, announced_at FROM teachings WHERE id = $1', [teachingId]);
    expect(row.url).toBe('videos/99_imani.mp4');
    expect(row.series_id).toBe(seriesId);
    expect(row.announced_at).not.toBeNull();

    const { rows: notes } = await pool.query("SELECT * FROM notifications WHERE dedupe_key = $1", [`video:${teachingId}`]);
    expect(notes).toHaveLength(1);
  });

  test('validation rejects bad input', async () => {
    const res = await request(app).post('/api/teachings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'x', url: '' });
    expect(res.status).toBe(400);

    const badSeries = await request(app).post('/api/teachings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Valid title', url: 'videos/1.mp4', seriesId: '00000000-0000-4000-8000-000000000000' });
    expect(badSeries.status).toBe(400);
  });

  test('invalid ids are 404, not 500', async () => {
    const res = await request(app).get('/api/teachings/not-a-uuid');
    expect(res.status).toBe(404);
  });

  test('list filters by series and search; series shows counts', async () => {
    const bySeries = await request(app).get(`/api/teachings?series=${seriesId}`);
    expect(bySeries.body.map((t) => t.id)).toEqual([teachingId]);

    const search = await request(app).get('/api/teachings?q=IMANI');
    expect(search.body.map((t) => t.id)).toContain(teachingId);

    const none = await request(app).get('/api/teachings?q=%25');
    expect(none.body.map((t) => t.id)).not.toContain(teachingId);

    const series = await request(app).get('/api/series');
    expect(series.body[0].teachings_count).toBe(1);

    const detail = await request(app).get(`/api/series/${seriesId}`);
    expect(detail.body.teachings).toHaveLength(1);

    const global = await request(app).get('/api/search?q=imani');
    expect(global.body.teachings.map((t) => t.id)).toContain(teachingId);
    expect(global.body.series).toHaveLength(0);
  });

  test('like toggle is per-user and is_liked comes back', async () => {
    const like = await request(app).post(`/api/teachings/${teachingId}/like`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(like.body).toEqual({ liked: true, likes_count: 1 });

    const mine = await request(app).get(`/api/teachings/${teachingId}`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(mine.body.is_liked).toBe(true);
    expect(mine.body.likes_count).toBe(1);

    const anon = await request(app).get(`/api/teachings/${teachingId}`);
    expect(anon.body.is_liked).toBe(false);

    const unlike = await request(app).post(`/api/teachings/${teachingId}/like`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(unlike.body).toEqual({ liked: false, likes_count: 0 });
  });

  test('views are counted', async () => {
    await request(app).post(`/api/teachings/${teachingId}/view`);
    const res = await request(app).post(`/api/teachings/${teachingId}/view`);
    expect(res.body.views).toBe(2);
  });

  test('comments: add, reply, like, edit flag, pin, moderation', async () => {
    const c = await request(app).post(`/api/teachings/${teachingId}/comments`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ content: '  Amina!  ' });
    expect(c.status).toBe(201);
    expect(c.body.content).toBe('Amina!');
    expect(c.body.edited_at).toBeNull();

    const empty = await request(app).post(`/api/teachings/${teachingId}/comments`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ content: '   ' });
    expect(empty.status).toBe(400);

    const reply = await request(app).post(`/api/teachings/comments/${c.body.id}/replies`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ content: 'Asante' });
    expect(reply.status).toBe(201);
    const nested = await request(app).post(`/api/teachings/comments/${reply.body.id}/replies`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ content: 'Reply to reply' });
    expect(nested.body.parent_id).toBe(c.body.id);

    const like = await request(app).post(`/api/teachings/comments/${c.body.id}/like`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(like.body).toEqual({ liked: true, likes: 1 });

    const pin = await request(app).post(`/api/teachings/comments/${c.body.id}/pin`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(pin.body.is_pinned).toBe(true);
    expect(pin.body.edited_at).toBeNull();

    const list = await request(app).get(`/api/teachings/${teachingId}/comments`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(list.body[0].is_liked).toBe(true);
    expect(list.body[0].replies).toHaveLength(2);

    const othersEdit = await request(app).put(`/api/teachings/comments/${c.body.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ content: 'hack' });
    expect(othersEdit.status).toBe(403);

    const edit = await request(app).put(`/api/teachings/comments/${c.body.id}`)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ content: 'Amina sana' });
    expect(edit.body.edited_at).not.toBeNull();

    // A moderator may delete someone else's comment.
    const mod = await createUser({ email: 'mod@example.com', role: 'moderator' });
    const del = await request(app).delete(`/api/teachings/comments/${reply.body.id}`)
      .set('Authorization', `Bearer ${mod.token}`);
    expect(del.status).toBe(200);
  });

  test('download returns a direct file URL for R2 videos', async () => {
    const res = await request(app).get(`/api/teachings/${teachingId}/download`);
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/\/api\/media\/r2\/videos\/99_imani\.mp4$/);
  });

  test('download refuses HLS-only stream videos when Stream is not configured', async () => {
    const res = await request(app).get(`/api/teachings/${legacy.streamId}/download`);
    expect(res.status).toBe(409);
  });

  test('share page renders OG tags and escapes HTML', async () => {
    await request(app).patch(`/api/teachings/${teachingId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Imani <script>x</script>', description: 'Maelezo' })
      .expect(200);
    const res = await request(app).get(`/v/${teachingId}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('og:title');
    expect(res.text).not.toContain('<script>x</script>');
  });

  test('progress powers continue watching', async () => {
    const save = await request(app).put('/api/me/progress')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ mediaType: 'video', mediaId: teachingId, position: 120, duration: 2700 });
    expect(save.status).toBe(200);

    const list = await request(app).get('/api/me/progress').set('Authorization', `Bearer ${user.token}`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].item.id).toBe(teachingId);
    expect(list.body[0].position_seconds).toBe(120);

    await request(app).put('/api/me/progress')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ mediaType: 'video', mediaId: teachingId, position: 2690, duration: 2700 });
    const done = await request(app).get('/api/me/progress').set('Authorization', `Bearer ${user.token}`);
    expect(done.body).toHaveLength(0);
  });

  test('deleting a series keeps its videos', async () => {
    await request(app).delete(`/api/series/${seriesId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    const t = await request(app).get(`/api/teachings/${teachingId}`);
    expect(t.status).toBe(200);
    expect(t.body.series_id).toBeNull();
  });
});

describe('prayers', () => {
  test('guest and user can submit; user sees only their own', async () => {
    const guest = await request(app).post('/api/prayers').send({ message: 'Niombee kazi mpya', fullName: 'Mgeni A' });
    expect(guest.status).toBe(201);

    const mine = await request(app).post('/api/prayers')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ message: 'Niombee afya njema' });
    expect(mine.status).toBe(201);
    expect(mine.body.full_name).toBe('Juma');

    const short = await request(app).post('/api/prayers').send({ message: 'hi' });
    expect(short.status).toBe(400);

    const list = await request(app).get('/api/prayers/mine').set('Authorization', `Bearer ${user.token}`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].status).toBe('new');

    const status = await request(app).patch(`/api/prayers/${mine.body.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'praying' });
    expect(status.body.status).toBe('praying');

    const bad = await request(app).patch(`/api/prayers/${mine.body.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'weird' });
    expect(bad.status).toBe(400);
  });
});

describe('live schedule, daily verse, admin', () => {
  test('schedule appears in upcoming list', async () => {
    const startsAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const res = await request(app).post('/api/live/schedule')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Maombi ya Jumapili', startsAt });
    expect(res.status).toBe(201);

    const list = await request(app).get('/api/live/schedule');
    expect(list.body.map((s) => s.id)).toContain(res.body.id);

    const { jobs } = require('../services/schedulerService');
    await jobs.sendLiveReminders();
    const { rows } = await pool.query('SELECT * FROM notifications WHERE dedupe_key = $1', [`live-reminder:${res.body.id}`]);
    expect(rows).toHaveLength(1);
    await jobs.sendLiveReminders();
    const again = await pool.query('SELECT * FROM notifications WHERE dedupe_key = $1', [`live-reminder:${res.body.id}`]);
    expect(again.rows).toHaveLength(1);
  });

  test('daily verse: today falls back to the latest past verse', async () => {
    const none = await request(app).get('/api/daily-verse/today');
    expect(none.status).toBe(404);

    const res = await request(app).post('/api/daily-verse')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ verseDate: '2020-01-01', reference: 'Zaburi 23:1', text: 'Bwana ndiye mchungaji wangu' });
    expect(res.status).toBe(201);

    const today = await request(app).get('/api/daily-verse/today');
    expect(today.body.reference).toBe('Zaburi 23:1');
    expect(today.body.is_today).toBe(false);
  });

  test('admin stats and role management', async () => {
    const stats = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${admin.token}`);
    expect(stats.status).toBe(200);
    expect(stats.body.totals.users_total).toBeGreaterThan(2);
    expect(stats.body.signups_14d).toHaveLength(14);

    const users = await request(app).get('/api/admin/users?q=juma').set('Authorization', `Bearer ${admin.token}`);
    expect(users.body.map((u) => u.id)).toContain(user.id);

    const self = await request(app).patch(`/api/admin/users/${admin.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'user' });
    expect(self.status).toBe(400);

    const promote = await request(app).patch(`/api/admin/users/${user.id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'moderator' });
    expect(promote.body.role).toBe('moderator');

    // Role change logs the user out so the new role takes effect.
    const old = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${user.token}`);
    expect(old.status).toBe(401);
  });
});

describe('admin website endpoints', () => {
  test('moderators can list comments; users cannot', async () => {
    const mod = await createUser({ email: 'mod2@example.com', role: 'moderator' });
    const ok = await request(app).get('/api/admin/comments').set('Authorization', `Bearer ${mod.token}`);
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body)).toBe(true);
    expect(ok.body[0]).toHaveProperty('teaching_title');

    const plain = await createUser({ email: 'plain@example.com' });
    const denied = await request(app).get('/api/admin/comments').set('Authorization', `Bearer ${plain.token}`);
    expect(denied.status).toBe(403);

    const stats = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${mod.token}`);
    expect(stats.status).toBe(403);
  });

  test('admin can broadcast an announcement', async () => {
    const freshAdmin = await createUser({ email: 'admin2@example.com', role: 'admin' });
    const res = await request(app).post('/api/admin/notifications')
      .set('Authorization', `Bearer ${freshAdmin.token}`)
      .send({ title: 'Ibada ya Jumapili', body: 'Karibu wote saa 3 asubuhi' });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('announcement');

    const feed = await request(app).get('/api/notifications');
    expect(feed.body.map((n) => n.id)).toContain(res.body.id);
  });

  test('admin can create a user who can then log in; moderators cannot', async () => {
    const boss = await createUser({ email: 'admin3@example.com', role: 'admin' });
    const res = await request(app).post('/api/admin/users')
      .set('Authorization', `Bearer ${boss.token}`)
      .send({ email: 'NewMod@Example.com', password: 'secret12', fullName: 'New Mod', role: 'moderator' });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('moderator');

    const dup = await request(app).post('/api/admin/users')
      .set('Authorization', `Bearer ${boss.token}`)
      .send({ email: 'newmod@example.com', password: 'secret12', fullName: 'Dup' });
    expect(dup.status).toBe(409);

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'newmod@example.com', password: 'secret12' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('moderator');

    const denied = await request(app).post('/api/admin/users')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ email: 'x@example.com', password: 'secret12', fullName: 'X' });
    expect(denied.status).toBe(403);
  });
});

describe('infrastructure', () => {
  test('media route is outside the API limiter and rejects odd keys', async () => {
    const res = await request(app).get('/api/media/r2/secret/../x');
    expect(res.status).toBe(404);
    expect(res.headers['ratelimit-limit']).toBeUndefined();
  });

  test('health check', async () => {
    const res = await request(app).get('/health');
    expect(res.body.status).toBe('ok');
  });

  test('assetlinks is valid JSON', async () => {
    const res = await request(app).get('/.well-known/assetlinks.json');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  test('device token registration links the signed-in user', async () => {
    const res = await request(app).post('/api/notifications/device-token')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ token: 'fcm-token-abcdefghijklmnop', platform: 'android' });
    expect(res.status).toBe(201);
    const { rows } = await pool.query('SELECT user_id FROM push_device_tokens WHERE token = $1', ['fcm-token-abcdefghijklmnop']);
    expect(rows[0].user_id).toBe(admin.id);
  });

  test('stream webhook rejects unsigned requests', async () => {
    const res = await request(app).post('/api/webhooks/cloudflare-stream').send({ uid: 'x' });
    expect(res.status).toBe(401);
  });
});

describe('shorts feed', () => {
  test('shorts are kept out of the normal feed and served with type=short', async () => {
    const boss = await createUser({ email: 'shorts-admin@example.com', role: 'admin' });
    const auth = { Authorization: `Bearer ${boss.token}` };
    const short = await request(app).post('/api/teachings').set(auth)
      .send({ title: 'Short ya imani', url: 'videos/1_short.mp4', isShort: true });
    expect(short.status).toBe(201);
    expect(short.body.is_short).toBe(true);
    const long = await request(app).post('/api/teachings').set(auth)
      .send({ title: 'Fundisho refu', url: 'videos/2_long.mp4' });
    expect(long.body.is_short).toBe(false);

    const feed = await request(app).get('/api/teachings');
    const ids = feed.body.map((t) => t.id);
    expect(ids).toContain(long.body.id);
    expect(ids).not.toContain(short.body.id);

    const shorts = await request(app).get('/api/teachings?type=short');
    expect(shorts.body.map((t) => t.id)).toEqual([short.body.id]);

    // likes and comments work on shorts like any video
    const liked = await request(app).post(`/api/teachings/${short.body.id}/like`).set(auth);
    expect(liked.status).toBe(200);
    const comment = await request(app).post(`/api/teachings/${short.body.id}/comments`).set(auth)
      .send({ content: 'Amina!' });
    expect(comment.status).toBe(201);

    const moved = await request(app).patch(`/api/teachings/${long.body.id}`).set(auth)
      .send({ title: 'Fundisho refu', isShort: true });
    expect(moved.body.is_short).toBe(true);
  });
});

describe('prayer feedback', () => {
  test('reply reaches the requester by email once, and is shown in Maombi yangu', async () => {
    const boss = await createUser({ email: 'pastor@example.com', role: 'admin' });
    const member = await createUser({ email: 'member@example.com' });
    const prayer = await request(app).post('/api/prayers')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'Niombee afya yangu' });
    emailService._sentInTests.length = 0;

    const res = await request(app).patch(`/api/prayers/${prayer.body.id}/status`)
      .set('Authorization', `Bearer ${boss.token}`)
      .send({ status: 'praying', reply: 'Tunakuombea, usiogope.' });
    expect(res.status).toBe(200);
    expect(res.body.admin_reply).toBe('Tunakuombea, usiogope.');
    expect(res.body.delivered).toEqual({ push: true, email: true });
    expect(res.body.old_status).toBeUndefined();
    expect(emailService._sentInTests).toHaveLength(1);
    expect(emailService._sentInTests[0].to).toBe('member@example.com');
    expect(emailService._sentInTests[0].text).toContain('Tunakuombea, usiogope.');

    // Same status and same reply again: nothing new is sent.
    const again = await request(app).patch(`/api/prayers/${prayer.body.id}/status`)
      .set('Authorization', `Bearer ${boss.token}`)
      .send({ status: 'praying' });
    expect(again.body.delivered).toEqual({ push: false, email: false });
    expect(again.body.admin_reply).toBe('Tunakuombea, usiogope.');
    expect(emailService._sentInTests).toHaveLength(1);

    const mine = await request(app).get('/api/prayers/mine').set('Authorization', `Bearer ${member.token}`);
    const mineRow = mine.body.find((p) => p.id === prayer.body.id);
    expect(mineRow.admin_reply).toBe('Tunakuombea, usiogope.');
    expect(mineRow.replied_at).toBeTruthy();
  });

  test('guest who left an email gets the status by email', async () => {
    const boss = await createUser({ email: 'pastor2@example.com', role: 'admin' });
    const prayer = await request(app).post('/api/prayers')
      .send({ message: 'Niombee safari', fullName: 'Mgeni B', email: 'guest@example.com' });
    emailService._sentInTests.length = 0;
    const res = await request(app).patch(`/api/prayers/${prayer.body.id}/status`)
      .set('Authorization', `Bearer ${boss.token}`)
      .send({ status: 'done' });
    expect(res.body.delivered).toEqual({ push: false, email: true });
    expect(emailService._sentInTests[0].to).toBe('guest@example.com');
  });
});

describe('resumable R2 video upload', () => {
  beforeAll(() => {
    process.env.R2_ACCESS_KEY_ID = 'test-key';
    process.env.R2_SECRET_ACCESS_KEY = 'test-secret';
    process.env.R2_ENDPOINT = 'https://acc.r2.cloudflarestorage.com';
    process.env.R2_BUCKET = 'amka';
  });

  test('start → part urls → complete', async () => {
    const boss = await createUser({ email: 'uploader@example.com', role: 'admin' });
    const auth = { Authorization: `Bearer ${boss.token}` };
    r2.send.mockResolvedValueOnce({ UploadId: 'up-123' });
    const start = await request(app).post('/api/upload/multipart/start').set(auth)
      .send({ title: 'Ibada Kuu', fileName: 'ibada.MP4', contentType: 'video/mp4' });
    expect(start.status).toBe(201);
    expect(start.body.uploadId).toBe('up-123');
    expect(start.body.key).toMatch(/^videos\/\d+_ibada_kuu\.mp4$/);
    expect(start.body.partSize).toBe(8 * 1024 * 1024);

    const urls = await request(app).post('/api/upload/multipart/part-urls').set(auth)
      .send({ key: start.body.key, uploadId: 'up-123', partNumbers: [1, 2] });
    expect(urls.status).toBe(200);
    expect(urls.body.urls['2']).toMatch(/partNumber=2&uploadId=up-123/);

    r2.send.mockResolvedValueOnce({});
    const done = await request(app).post('/api/upload/multipart/complete').set(auth)
      .send({ key: start.body.key, uploadId: 'up-123', parts: [{ partNumber: 2, etag: '"b"' }, { partNumber: 1, etag: '"a"' }] });
    expect(done.status).toBe(200);
    const completeCall = r2.send.mock.calls.at(-1)[0];
    expect(completeCall.input.MultipartUpload.Parts.map((p) => p.PartNumber)).toEqual([1, 2]);

    const bad = await request(app).post('/api/upload/multipart/part-urls').set(auth)
      .send({ key: '../etc/passwd', uploadId: 'x', partNumbers: [1] });
    expect(bad.status).toBe(400);

    const member = await createUser({ email: 'not-admin-uploader@example.com' });
    const notAdmin = await request(app).post('/api/upload/multipart/start')
      .set('Authorization', `Bearer ${member.token}`).send({});
    expect(notAdmin.status).toBe(403);
  });
});
