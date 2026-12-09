-- Shorts: vertical clips that live in their own TikTok-style feed. They reuse
-- teachings (likes, comments, views, Stream/R2 storage) with a flag.
ALTER TABLE teachings ADD COLUMN IF NOT EXISTS is_short BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS teachings_shorts_feed_idx
  ON teachings (created_at DESC) WHERE is_short AND status = 'completed';

-- Prayer feedback: the servant can answer a request with a short message.
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS admin_reply TEXT;
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ;
