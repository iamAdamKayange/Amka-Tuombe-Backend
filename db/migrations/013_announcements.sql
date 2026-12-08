-- 013: admin "announcement" push notifications from the admin website.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('live', 'video', 'audio', 'daily', 'announcement'));

CREATE INDEX IF NOT EXISTS comments_recent_idx ON comments (created_at DESC);
