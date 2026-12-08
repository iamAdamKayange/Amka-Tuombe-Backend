#!/usr/bin/env bash
# Update the server to the latest code:  ./scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

git pull --ff-only
./scripts/backup-db.sh
docker compose up -d --build
docker image prune -f >/dev/null
sleep 5
docker compose ps
if docker compose exec -T api wget -qO- http://127.0.0.1:5000/health >/dev/null 2>&1; then
  echo "✓ API iko hai"
else
  echo "⚠ API haijibu. Angalia: docker compose logs --tail=100 api"
  exit 1
fi
