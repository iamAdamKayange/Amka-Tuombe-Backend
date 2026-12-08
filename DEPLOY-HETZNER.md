# Kuhamisha Backend kwenda Hetzner

Server moja ya Hetzner inaendesha vitu vitatu ndani ya Docker:

| Huduma | Kazi |
|---|---|
| `db` | PostgreSQL 17 (data inakaa kwenye volume `pgdata`) |
| `api` | Node.js API + socket.io + kazi za nyuma (live, Stream, neno la siku) |
| `caddy` | HTTPS ya bure (Let's Encrypt) na reverse proxy |

> Server ndogo inatosha kuanza: **CX22 (2 vCPU, 4GB RAM)**, Ubuntu 24.04.
> Video hazipiti kwenye server (ziko Cloudflare Stream/R2), kwa hiyo bandwidth ni ndogo.

---

## 1. Andaa server (mara moja tu)

1. Hetzner Cloud Console → **Add Server** → Ubuntu 24.04 → CX22 → weka SSH key yako.
2. Kwenye DNS ya domain yako, weka **A record**: `api.domain-yako.com → IP ya server`.
3. Ingia na usakinishe Docker na firewall:

```bash
ssh root@IP_YA_SERVER

apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh

ufw allow OpenSSH
ufw allow 80
ufw allow 443
ufw --force enable

# Mtumiaji wa deploy (si root)
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh
mkdir -p /opt/amka && chown deploy:deploy /opt/amka
```

## 1b. Server tayari ina nginx (tovuti zingine)?

Usiwashe Caddy, kwa sababu itagongana na nginx kwenye port 80/443. Acha `COMPOSE_PROFILES` tupu ndani ya `.env`.
API itasikiliza `127.0.0.1:5050` pekee, na nginx itaipelekea maombi:

```bash
cd /opt/amka && set -a && . ./.env && set +a
cp deploy/nginx-amka.conf /etc/nginx/sites-available/amka
sed -i "s/__DOMAIN__/$DOMAIN/g; s/__API_PORT__/${API_PORT:-5050}/g" /etc/nginx/sites-available/amka
ln -sf /etc/nginx/sites-available/amka /etc/nginx/sites-enabled/amka
nginx -t && systemctl reload nginx
apt install -y certbot python3-certbot-nginx   # kama haipo
certbot --nginx -d "$DOMAIN" --redirect -m "$ACME_EMAIL" --agree-tos -n
```

## 2. Weka code na `.env`

```bash
su - deploy
git clone <URL-YA-REPO-YA-BACKEND> /opt/amka
cd /opt/amka
cp .env.example .env
nano .env
```

Jaza angalau hivi:

- `DOMAIN`, `PUBLIC_BASE_URL` (mfano `https://api.domain-yako.com`), `ACME_EMAIL`
- `JWT_SECRET`: tengeneza kwa `openssl rand -hex 32`
  - **Ukitaka watumiaji wa sasa wasilazimike kuingia upya**, tumia `JWT_SECRET` ile ile ya Render.
- `POSTGRES_PASSWORD`: tengeneza kwa `openssl rand -hex 24`
- `R2_*`, `CLOUDFLARE_*`, `YOUTUBE_*`, `FIREBASE_SERVICE_ACCOUNT_BASE64`: nakili kutoka Render → Environment
- `SMTP_*`: kwa ajili ya code za "Umesahau password"

## 3a. Kutumia Neon (database ya nje), bila kuhamisha

Weka hizi ndani ya `.env` na uache `COMPOSE_PROFILES` tupu:
```
DATABASE_URL=<Neon connection string, DIRECT (host bila "-pooler")>
DB_SSL=true
```
Kabla ya kuwasha kwa mara ya kwanza, fungua **Neon Console → Branches → Create branch**. Hiyo ni nakala ya backup, kwa sababu migration `012` itabadilisha data.
Kisha: `docker compose up -d --build`

## 3. Hamisha database kutoka Render (Postgres kwenye server hii)

Kwenye Render → Database → **External Database URL**, nakili, kisha:

```bash
cd /opt/amka
OLD_DATABASE_URL='postgresql://...render.com/...' ./scripts/import-from-render.sh
```

Script inachukua dump, inaiweka kwenye Postgres mpya, kisha inawasha API.
Migration `012` itabadilisha link zote za zamani za `onrender.com/api/media/r2/...`
kuwa *keys*, kwa hiyo audio na picha za zamani zitafunguka kupitia domain mpya.

Kama hakuna data ya zamani ya kuhamisha:

```bash
docker compose up -d --build
```

## 4. Hakiki

```bash
curl https://api.domain-yako.com/health
# {"status":"ok","database":"connected",...}
docker compose ps
docker compose logs -f api
```

## 5. Badilisha app ya Flutter

Jenga app ikielekeza kwenye server mpya:

```bash
flutter build appbundle --release --dart-define=API_HOST=https://api.domain-yako.com
```

(Au badilisha `defaultValue` ndani ya `lib/utils/constants.dart`.)

### Kipindi cha mpito (watumiaji wenye app ya zamani)

App zilizo tayari kwenye simu za watu bado zinaita `amka-tuombe-backend-tv.onrender.com`.
Ili zisivunjike hadi watu wasasishe app, fanya hivi:

1. **Deploy code hii mpya pia kwenye Render** (push kwenye repo, Render inajideploy yenyewe).
   Code mpya inafanya kazi na app za zamani na mpya.
2. Kwenye Render, badilisha `DATABASE_URL` ielekeze kwenye Postgres ya Hetzner, ili data iwe moja.
   - Kwenye `docker-compose.yml`, ongeza `ports: ["5432:5432"]` kwenye huduma ya `db`.
   - Ruhusu port 5432 kwa **IP za Render pekee**. Unazipata kwenye Render → Settings → Outbound IPs:
     `ufw allow from <RENDER_IP> to any port 5432`
   - Weka `DB_SSL=false` kwenye Render, au washa SSL kwenye Postgres.
   - Weka `DISABLE_SCHEDULER=true` kwenye Render, ili notifications zisitumwe mara mbili.
3. Baada ya wiki 2–4, watumiaji wengi wakishasasisha app, zima Render, funga port 5432,
   na uondoe `ports` kwenye huduma ya `db`.

> Usiache Render iendeshe code ya **zamani** ikiwa imeunganishwa na database iliyopita migration 012.
> Code ya zamani haielewi media keys, kwa hiyo audio za zamani hazitacheza.

## 6. Backups (lazima!)

```bash
crontab -e
# Kila siku saa 8:15 usiku (saa za server)
15 2 * * * /opt/amka/scripts/backup-db.sh >> /opt/amka/backups/backup.log 2>&1
```

Backups zinahifadhiwa `backups/` kwa siku 14. Ili nakala ikae nje ya server, sakinisha
`rclone`, unganisha na R2, kisha weka `BACKUP_RCLONE_TARGET=r2:amka-backups` kwenye `.env`.
Pia washa **Backups** kwenye Hetzner Console (inaongeza 20% ya bei).

Kurudisha backup:

```bash
./scripts/restore-db.sh backups/amka-20260101-021500.sql.gz
```

## 7. Kusasisha (deploy) toleo jipya

```bash
cd /opt/amka && ./scripts/deploy.sh
```

Au deploy ya moja kwa moja kutoka GitHub: weka secrets `HETZNER_HOST`, `HETZNER_USER` (`deploy`),
`HETZNER_SSH_KEY` (private key) na `HETZNER_APP_DIR` (`/opt/amka`). Kila push kwenye `main`
itaendesha tests, na zikipita itadeploy.

## 8. Cloudflare Stream webhook (hiari, inashauriwa)

Cloudflare Dashboard → Stream → Webhooks → URL: `https://api.domain-yako.com/api/webhooks/cloudflare-stream`.
Nakili *secret* uiweke kama `CLOUDFLARE_STREAM_WEBHOOK_SECRET`. Bila webhook, server bado
inaangalia video zinazochakatwa kila dakika 1.

## 9. R2 kupitia CDN (hiari, inaongeza kasi sana)

R2 bucket → Settings → **Custom Domain** (mfano `media.domain-yako.com`), kisha weka
`R2_PUBLIC_URL=https://media.domain-yako.com`. Audio na picha zitatoka moja kwa moja kwenye
Cloudflare CDN badala ya kupita kwenye server.

## Amri za kila siku

| Kazi | Amri |
|---|---|
| Logs | `docker compose logs -f --tail=100 api` |
| Restart | `docker compose restart api` |
| Ingia DB | `docker compose exec db psql -U $POSTGRES_USER $POSTGRES_DB` |
| Kumfanya mtu admin | `docker compose exec db psql -U amkatuombe amkatuombe -c "UPDATE users SET role='admin', token_version=token_version+1 WHERE email='x@y.com';"` |
