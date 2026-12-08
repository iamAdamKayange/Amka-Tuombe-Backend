-- 012: Mega plan — roles, sessions, portable media keys, series, progress,
-- live schedule, daily verse, password reset, Cloudflare Stream readiness.

-- ---------- Users: moderator role + session versioning ----------
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'moderator', 'user'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

UPDATE users SET email = LOWER(TRIM(email)) WHERE email <> LOWER(TRIM(email));

-- ---------- Portable media: store R2 keys, not host-specific URLs ----------
-- Old rows look like https://<old-host>/api/media/r2/audio/123_x.mp3.
-- After this they hold just audio/123_x.mp3 and the API builds the URL
-- for whatever host/CDN is current (so moving Render -> Hetzner is safe).
UPDATE teachings
SET url = regexp_replace(url, '^https?://[^/]+/api/media/r2/', '')
WHERE url ~ '^https?://[^/]+/api/media/r2/';

UPDATE teachings
SET video_url = regexp_replace(video_url, '^https?://[^/]+/api/media/r2/', '')
WHERE video_url ~ '^https?://[^/]+/api/media/r2/';

UPDATE teachings
SET thumbnail = regexp_replace(thumbnail, '^https?://[^/]+/api/media/r2/', '')
WHERE thumbnail ~ '^https?://[^/]+/api/media/r2/';

UPDATE audio_sermons
SET audio_url = regexp_replace(audio_url, '^https?://[^/]+/api/media/r2/', '')
WHERE audio_url ~ '^https?://[^/]+/api/media/r2/';

UPDATE audio_sermons
SET thumbnail = regexp_replace(thumbnail, '^https?://[^/]+/api/media/r2/', '')
WHERE thumbnail ~ '^https?://[^/]+/api/media/r2/';

UPDATE users
SET avatar_url = regexp_replace(avatar_url, '^https?://[^/]+/api/media/r2/', '')
WHERE avatar_url ~ '^https?://[^/]+/api/media/r2/';

UPDATE notifications
SET url = regexp_replace(url, '^https?://[^/]+/api/media/r2/', '')
WHERE url ~ '^https?://[^/]+/api/media/r2/';

-- ---------- Series / categories ----------
CREATE TABLE IF NOT EXISTS series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  thumbnail TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS series_set_updated_at ON series;
CREATE TRIGGER series_set_updated_at BEFORE UPDATE ON series
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS series_order_idx ON series (sort_order, created_at DESC);

ALTER TABLE teachings
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES series(id) ON DELETE SET NULL;
ALTER TABLE audio_sermons
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES series(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS teachings_series_idx ON teachings (series_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audio_sermons_series_idx ON audio_sermons (series_id, created_at DESC);

-- ---------- Cloudflare Stream readiness + MP4 downloads ----------
ALTER TABLE teachings ADD COLUMN IF NOT EXISTS stream_uid TEXT;
ALTER TABLE teachings ADD COLUMN IF NOT EXISTS download_url TEXT;
ALTER TABLE teachings ADD COLUMN IF NOT EXISTS announced_at TIMESTAMPTZ;

UPDATE teachings
SET stream_uid = substring(
  COALESCE(url, video_url)
  FROM '(?:videodelivery\.net|cloudflarestream\.com)/([a-fA-F0-9]{32})'
)
WHERE stream_uid IS NULL
  AND COALESCE(url, video_url) ~ '(videodelivery\.net|cloudflarestream\.com)/[a-fA-F0-9]{32}';

-- Everything that already exists has already been announced.
UPDATE teachings SET announced_at = COALESCE(announced_at, created_at);

CREATE INDEX IF NOT EXISTS teachings_processing_idx
  ON teachings (status, created_at DESC)
  WHERE status = 'processing';

-- ---------- Comments: real "edited" flag (pinning is not an edit) ----------
ALTER TABLE comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

-- ---------- Continue watching / listening ----------
CREATE TABLE IF NOT EXISTS watch_progress (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('video', 'audio')),
  media_id UUID NOT NULL,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, media_type, media_id)
);

CREATE INDEX IF NOT EXISTS watch_progress_recent_idx
  ON watch_progress (user_id, updated_at DESC);

-- ---------- Prayer requests: "my requests" ----------
CREATE INDEX IF NOT EXISTS prayer_requests_user_idx
  ON prayer_requests (user_id, created_at DESC);

-- ---------- Live schedule ----------
CREATE TABLE IF NOT EXISTS live_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(240) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  stream_url TEXT,
  reminder_sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS live_schedules_set_updated_at ON live_schedules;
CREATE TRIGGER live_schedules_set_updated_at BEFORE UPDATE ON live_schedules
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS live_schedules_starts_idx ON live_schedules (starts_at);

-- ---------- Daily verse ----------
CREATE TABLE IF NOT EXISTS daily_verses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verse_date DATE NOT NULL UNIQUE,
  reference VARCHAR(120) NOT NULL,
  text TEXT NOT NULL,
  notified_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS daily_verses_set_updated_at ON daily_verses;
CREATE TRIGGER daily_verses_set_updated_at BEFORE UPDATE ON daily_verses
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Password reset codes ----------
CREATE TABLE IF NOT EXISTS password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS password_resets_user_idx
  ON password_resets (user_id, created_at DESC);
