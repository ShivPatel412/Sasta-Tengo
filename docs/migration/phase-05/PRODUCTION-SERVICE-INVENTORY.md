# Sasta-Tengo Production Service Inventory

- **As-Of Date (UTC)**: `2026-12-10`
- **Secret Policy**: All credentials, database passwords, API keys, and proxy secrets are redacted; only variable names and non-secret operational flags are recorded.

---

## 1. Active Production & Infrastructure Containers (`docker ps`)

| Container Name | Image / Digest (Observed) | Bound / Exposed Ports | Restart / Health | Resource Caps | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`serveros-sasta-tengo-app-1`** | `serveros-sasta-tengo-app` (`sha256:785c6ae5769baf790ab06beb4a9fedf8404f7fe884d3eb3893b9ce6aa9b2d25b`, rev `unknown`) | `127.0.0.1:13003->3000/tcp` | `unless-stopped` / `healthy` (`30s` HTTP probe) | `2.0` CPU, `2048m` RAM, `no-new-privileges:true` | Self-hosted Sasta-Tengo Studio & Admin app |
| **`shiv-master-mysql`** | `mysql:8.4` (`sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902`) | `127.0.0.1:3307->3306/tcp` | Running (`Up 4 days`) | Default | Production DB (`shiv_master_local`) |
| **`postgres_shared`** | `pgvector/pgvector:pg16` | `127.0.0.1:5432->5432/tcp` | `healthy` (`Up 4 days`) | Default | Shared Postgres/pgvector host |
| **`n8n`** | `docker.n8n.io/n8nio/n8n:latest` | `0.0.0.0:5678->5678/tcp` | Running (`Up 4 days`) | Default | Automation workflows (`n8n.shivpatel.in`) |
| **`traefik`** | `traefik:3.7.13` | `0.0.0.0:80/443->80/443` | Running (`Up 4 days`) | Default | Internal TLS reverse proxy |
| **`reel-media`** | `nginx:stable-alpine` | `127.0.0.1:8090->80/tcp` | Running (`Up 4 days`) | Default | Static media host (`media.shivpatel.in`) |
| **`dockhand` / `homarr`** | `fnsys/dockhand:latest` / `ghcr.io/homarr-labs/homarr:latest` | `3050`, `7575` | `healthy` (`Up 4 days`) | Default | Host UI & container dashboard |
| **`shiv-serveros-*`** | `cd0e9518bda5`, `5ffa46baafcf`, `6b645a37f49b` | `127.0.0.1:8443/18080/18443` | Running (`db`/`redis`/`web` healthy) | Default | ServerOS control plane (`serveros.shivpatel.in`) |
| **`wordpress` / `wordpress-db`** | `wordpress:latest` / `mysql:8.0` | Internal / Traefik | Running / `healthy` | Default | Separate site (`wordpress.shivpatel.in`) |

---

## 2. Sasta-Tengo Application Runtime Inventory (`serveros-sasta-tengo-app-1`)

- **Docker Networks**: `sasta-db-net` (MySQL bridge), `serveros-sasta-tengo_frontend` (app bridge).
- **Volumes & Host Mounts**:
  - `/home/patelsastatengo/server-data/sasta-tengo/media -> /app/media` (`RW`)
  - MySQL data volume: `shiv-master-mysql-data` (plus named staging/unrelated volumes `shiv-serveros_*`).
- **Database**: `shiv_master_local` (`41` tables currently live; `101` + `next_schema_migrations` = `102` tables targeted after Phase 5E approved migration).
- **Public Domains (`/etc/cloudflared/config.yml` & Worker split)**:
  - `shivpatel.in`, `www.shivpatel.in` -> Cloudflare Worker (`shivpatel-public.shivpatel-studio.workers.dev`)
  - `studio.shivpatel.in` -> `cloudflared` -> `http://127.0.0.1:13003`
  - `n8n.shivpatel.in` -> `https://localhost:443`
  - `media.shivpatel.in` -> `http://127.0.0.1:8090`
- **Observed Environment Variables (Names & Non-Secret Flags Only)**:
  - Database: `DB_HOST=shiv-master-mysql`, `DB_PORT=3306`, `DB_NAME=shiv_master_local`, `DB_USER=sasta_app`, `DB_SSL=false`, `DB_PASSWORD=[REDACTED]`
  - Runtime/Origin: `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, `NEXT_TELEMETRY_DISABLED=1`, `APP_ORIGIN=[REDACTED]`, `ADMIN_EMAIL=[REDACTED]`, `MEDIA_STORAGE_ROOT=/app/media`
  - Security/Auth Secrets: `RATE_LIMIT_SECRET=[REDACTED]`, `TRUSTED_PROXY_SECRET=[REDACTED]`, `PROJECT_AUTOMATION_KEY=[REDACTED]`, `PROJECT_GITHUB_OWNER=[REDACTED]`
  - Safety/Mode Flags: `MASTER_DASHBOARD_ENABLED=1`, `LOCAL_PREVIEW=0`, `MIGRATION_READ_ONLY=0`, `MAIL_DELIVERY_ENABLED=0`, `WORKSPACE_ALLOW_MIGRATION=0`, `PROJECT_ALLOW_MIGRATION=0`, `PROJECT_AUTOMATION_AUTO_PUBLISH=0`, `TRUST_CF_CONNECTING_IP=0`, `TRUSTED_PROXY_REQUIRED=1`

---

## 3. Host Scheduled Services & Timers (`systemctl`)

- **Enabled & Active**:
  - `v7-asset-host.service` (`--bind 172.21.0.1 --port 8091`)
  - `v7-dashboard-queue.timer`, `v7-production-queue.timer`, `v7-private-staging.timer`
  - `shiv-gpu-dashboard.service`, `shiv-gpu-monitor.timer`, `shiv-gpu-alerts.timer`, `shiv-gpu-power-verify.timer`
  - `shiv-origin-tls.timer`, `shiv-origin-renewal.timer`, `cloudflare-watchdog.timer`, `cloudflared-update.timer`
- **Disabled & Inactive**:
  - `shiv-collector.timer` / `shiv-collector.service`
  - `shiv-master-push.timer` / `shiv-master-push.service`
  - `v7-production-progress.timer`
