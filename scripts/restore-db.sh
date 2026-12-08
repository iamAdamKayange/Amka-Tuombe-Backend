#!/usr/bin/env bash
# Restore a backup:  ./scripts/restore-db.sh backups/amka-YYYYMMDD-HHMMSS.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

FILE="${1:?Tumia: restore-db.sh <backup.sql.gz>}"
read -r -p "Hii itafuta data yote ya sasa kwenye database na kuweka ya $FILE. Endelea? (ndiyo/hapana) " answer
[ "$answer" = "ndiyo" ] || { echo "Imesitishwa."; exit 1; }

docker compose stop api
docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
gunzip -c "$FILE" | docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
docker compose start api
echo "Restore imekamilika."
