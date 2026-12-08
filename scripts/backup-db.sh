#!/usr/bin/env bash
# Daily Postgres backup. Cron (as root):  15 2 * * * /opt/amka/scripts/backup-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
mkdir -p backups
FILE="backups/amka-$(date +%Y%m%d-%H%M%S).sql.gz"

if [ -n "${DATABASE_URL:-}" ]; then
  # External database (Neon etc.)
  docker run --rm postgres:17-alpine pg_dump "$DATABASE_URL" --no-owner --no-acl | gzip -9 > "$FILE"
else
  docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl \
    | gzip -9 > "$FILE"
fi

find backups -name 'amka-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "Backup saved: $FILE ($(du -h "$FILE" | cut -f1))"

# Optional off-server copy (recommended): configure rclone with an R2 remote named "r2".
if command -v rclone >/dev/null 2>&1 && [ -n "${BACKUP_RCLONE_TARGET:-}" ]; then
  rclone copy "$FILE" "$BACKUP_RCLONE_TARGET"
  echo "Copied to $BACKUP_RCLONE_TARGET"
fi
