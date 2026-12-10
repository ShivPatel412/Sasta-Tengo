# Sasta-Tengo Production Architecture Documentation

- **As-Of Date (UTC)**: `2026-12-10`
- **Deployed Production State**: Pre-Phase-5 container `serveros-sasta-tengo-app-1` (`sha256:785c6ae5...`, `org.opencontainers.image.revision=unknown`) + `shiv-master-mysql` (`shiv_master_local`, `41` tables).
- **Phase 5 Candidate Code State**: Verified in repository (`fix/phase5-audit-remediation`, `c8a27e9...`), rehearsed in isolated Phase 5C/5D staging, **not yet cut over to production**.

---

## 1. Verified Infrastructure Layers (Actual Paths vs Planned/Disabled)

- **Windows 11 Host**: Runs WSL2 Ubuntu virtual disk (`/dev/sdd`, `1007G`), secondary Windows storage (`E:\` mounted at `/mnt/e`, `3.7T`), NVIDIA GeForce RTX 3080 (`10,240 MiB` VRAM).
- **WSL2 Ubuntu Runtime**: Hosts Docker Engine, `cloudflared` tunnel daemon, `systemd` timers/services (`shiv-gpu-*`, `v7-*`), ServerOS stack (`shiv-serveros-*`), and `/opt/shiv-control` scripts.
- **Public Apex & WWW (`shivpatel.in`, `www.shivpatel.in`)**: Served by Cloudflare Worker (`shivpatel-public.shivpatel-studio.workers.dev`) using Hyperdrive (verified in [HOSTING_SPLIT_READINESS.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/HOSTING_SPLIT_READINESS.md)). Legacy Vercel deployment (`sasta-tengo-six.vercel.app`) reports `live=false` / paused, not active runtime.
- **Self-Hosted Studio (`studio.shivpatel.in`)**: Routed via `cloudflared` tunnel ingress (`/etc/cloudflared/config.yml`) -> `http://127.0.0.1:13003` -> Docker container `serveros-sasta-tengo-app-1` (`3000/tcp`).
- **Traefik (`traefik:3.7.13`, `0.0.0.0:80/443`)**: Serves internal HTTPS reverse-proxy routes for `n8n.shivpatel.in`, `dockhand.shivpatel.in`, `wordpress.shivpatel.in`, and `serveros.shivpatel.in` (not in `studio.shivpatel.in` traffic path, which goes `cloudflared -> 127.0.0.1:13003`).
- **Databases**:
  - Production Studio MySQL: `shiv-master-mysql` (`mysql:8.4`, `127.0.0.1:3307->3306`, volume `shiv-master-mysql-data`, DB `shiv_master_local`) connected via Docker bridge network `sasta-db-net`.
  - Shared Postgres: `postgres_shared` (`pgvector/pgvector:pg16`, `127.0.0.1:5432->5432`) & `shiv-serveros-db-1` (`cd0e9518bda5`).
- **Media Storage**: Bind mount `/home/patelsastatengo/server-data/sasta-tengo/media -> /app/media` (`RW`) inside `serveros-sasta-tengo-app-1`; separate `reel-media` (`nginx:stable-alpine`, `127.0.0.1:8090->80`) serves `media.shivpatel.in`.
- **n8n (`docker.n8n.io/n8nio/n8n:latest`, port `5678`)**: Runs on `db-net` & `traefik-net`; `236` workflows in personal project `UWCIZeLCvuUGM9uC`. Callback endpoints on Sasta-Tengo currently fail closed (`503` without `AUTOMATION_CALLBACK_KEY`); dashboard workflow triggers disabled by default (`WORKSPACE_N8N_WORKFLOWS` unset).
- **Gaming V7**: Runs host systemd units (`v7-asset-host.service` on `172.21.0.1:8091`, `v7-dashboard-queue.timer`, `v7-production-queue.timer`, `v7-private-staging.timer`). `v7-production-progress.timer` is currently **disabled/inactive**.
- **PC Status Collector**: `/opt/shiv-control/collector.py` + `push_snapshot.py` currently **disabled/inactive** (`shiv-collector.timer`, `shiv-master-push.timer`); `/var/lib/shiv-control/snapshot.json` stale from `2026-12-04`; `CONTROL_ROOM_PUSH_KEY` unset on prod app (`/api/overview` returns `503`).
- **Local AI Runtimes (`MD-12`)**: Planned support for allowlisted localhost/private endpoints via `AI_RUNTIME_ALLOWLIST`; currently **unconfigured / no runtime listening** on ports `11434`, `8080`, `1234`.
- **Backup Flow**: `backup-crypto.mjs` (`STP4GCM1` AES-256-GCM) writes primary encrypted sets to `/home/patelsastatengo/server-recovery/sasta-tengo/` and secondary encrypted copies to `/mnt/e/ServerBackups/Projects/sasta-tengo/`, with keys stored separately in `/home/patelsastatengo/.config/sasta-tengo/backup-keys/`.

---

## 2. Architecture Diagram (Actual Flow & Planned Integrations)

```mermaid
flowchart TB
  User["User / Admin Browser"] -->|"HTTPS apex / www"| CFW["Cloudflare Worker (shivpatel.in)"]
  User -->|"HTTPS studio.shivpatel.in"| CFT["Cloudflared Tunnel (WSL host)"]
  User -->|"HTTPS n8n / serveros / dockhand"| CFT

  CFT -->|"http://127.0.0.1:13003"| App["serveros-sasta-tengo-app-1 (Next.js :3000)"]
  CFT -->|"http://127.0.0.1:8090"| ReelMedia["reel-media (nginx)"]
  CFT -->|"https://localhost:443"| Traefik["Traefik :443"]

  Traefik --> N8N["n8n (:5678, db-net + traefik-net)"]
  Traefik --> ServerOS["shiv-serveros-web-1 / Dockhand"]

  App -->|"Auth: shiv_admin HttpOnly cookie -> next_sessions"| MySQL["shiv-master-mysql (mysql:8.4, sasta-db-net)"]
  App -->|"RW mount /app/media"| MediaDir["/home/patelsastatengo/server-data/sasta-tengo/media"]

  MySQL --- MySQLVol["Volume: shiv-master-mysql-data"]
  MySQL -.->|"Read-only pgvector shared host"| PG["postgres_shared (:5432, isolated from Sasta-Tengo MySQL)"]

  Collector["/opt/shiv-control/collector.py (DISABLED/STALE)"] -.->|"Unconfigured CONTROL_ROOM_PUSH_KEY (503)"| App
  V7["Gaming V7 Workers & Asset Host (:8091)"] -.->|"v7-production-progress.timer DISABLED"| App
  AI["Local AI Ollama/llama.cpp (NOT RUNNING)"] -.->|"Requires AI_RUNTIME_ALLOWLIST (BLOCKED)"| App

  MySQL -->|"Phase 5B STP4GCM1 Encrypted Backup"| PrimaryBkp["WSL: ~/server-recovery/sasta-tengo/"]
  MediaDir --> PrimaryBkp
  PrimaryBkp -->|"Copy Encrypted Only"| SecBkp["E: Drive (/mnt/e/ServerBackups/Projects/sasta-tengo/)"]
  KeyStore["~/.config/sasta-tengo/backup-keys/ (mode 600, separate)"] -.->|"Decrypts Only Isolated Restore"| PrimaryBkp
```
