#!/usr/bin/env bash
# One-time move of the old Render database into the Hetzner Postgres.
#   OLD_DATABASE_URL='postgresql://...render.com/db' ./scripts/import-from-render.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

: "${OLD_DATABASE_URL:?Weka OLD_DATABASE_URL (External Database URL ya Render)}"

echo "1/4 Kusimamisha API..."
docker compose stop api || true
docker compose up -d db

echo "2/4 Kuchukua dump kutoka Render..."
mkdir -p backups
DUMP="backups/render-import-$(date +%Y%m%d-%H%M%S).sql"
docker run --rm postgres:17-alpine pg_dump "$OLD_DATABASE_URL" --no-owner --no-acl > "$DUMP"
echo "   Dump: $DUMP ($(du -h "$DUMP" | cut -f1))"

echo "3/4 Kuweka data kwenye Postgres ya Hetzner..."
docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$DUMP"

echo "4/4 Kuwasha API (itaendesha migrations mpya, ikiwemo 012)..."
docker compose up -d --build api
sleep 5
docker compose logs --tail=40 api
echo "Tayari. Hakiki: curl https://$DOMAIN/health"
