# Vercel Disconnection Readiness Assessment

- **As-Of Date (UTC)**: `2026-12-10`
- **Authorization Status**: **Audit Only — Vercel has NOT been disconnected and GitHub integration remains untouched pending explicit operator approval.**
- **Evidence Sources**: Codebase grep across `app/`, `lib/`, `components/`, `scripts/`, `package.json`, `next.config.mjs`, plus [HOSTING_SPLIT_READINESS.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/HOSTING_SPLIT_READINESS.md), [vercel-baseline.txt](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/recovery/vercel-baseline.txt), `/etc/cloudflared/config.yml`, and `/opt/shiv-control/push_snapshot.py`.

---

## 1. Dependency Classification Matrix

| Capability / Surface | Classification | Observed Evidence & Status |
| :--- | :--- | :--- |
| **Application Hosting (Studio Dashboard)** | **Replaced** | Hosted locally on Docker `serveros-sasta-tengo-app-1` (`127.0.0.1:13003->3000/tcp`) behind `cloudflared` tunnel (`studio.shivpatel.in`). |
| **Apex Domain Routing (`shivpatel.in`)** | **Replaced** | Served by Cloudflare Worker (`shivpatel-public.shivpatel-studio.workers.dev`) using Worker routes per [HOSTING_SPLIT_READINESS.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/HOSTING_SPLIT_READINESS.md). Historical Vercel deployment `dpl_Hcs3YFGNkQs4m4cws6mrgvR43vmH` (`live=false`) is paused/HTTP 402. |
| **WWW Domain Routing (`www.shivpatel.in`)** | **Replaced** | Routed by Cloudflare Worker alongside apex domain; however **stale push client** `/opt/shiv-control/push_snapshot.py` still targets `https://www.shivpatel.in/api/control-room/snapshot` instead of `https://studio.shivpatel.in`. |
| **Dashboard Routing (`/dashboard/*`)** | **Replaced** | Served by `studio.shivpatel.in` (`127.0.0.1:13003`); legacy public worker `/dashboard/login` redirects to `studio.shivpatel.in/dashboard/login`. |
| **API Hosting (`/api/v1/*`, `/api/admin/*`)** | **Replaced** | Public APIs served by Cloudflare Worker (`shivpatel.in`) + local self-hosted container (`studio.shivpatel.in`); all `60` `/api/admin/*` routes run in self-hosted Next.js. |
| **Database Hosting** | **Replaced** | Self-hosted MySQL 8.4 (`shiv-master-mysql` / `shiv_master_local`) + Cloudflare Hyperdrive (legacy MariaDB) for public Worker. Historical Vercel provider identity unverified (`vercel-baseline.txt`). |
| **Media Hosting (`/app/media`)** | **Replaced** | Local Docker bind mount `/home/patelsastatengo/server-data/sasta-tengo/media` + `reel-media` (`media.shivpatel.in`), zero runtime `@vercel/blob` usage. |
| **Blob Storage SDK References (`@vercel/blob`)** | **Removed** | Absent from `package.json`, `app/`, `lib/`, and `components/` (`github-inspection.mjs` contains only a passive npm-package label map entry `'@vercel/blob': 'Vercel Blob'`). Historical 28 JPEGs & 28 V7 assets remain backed up offline; **1 legacy project asset (`1/3`) historical blob provenance noted in `reconciled-stage.txt`**. |
| **Scheduled Jobs / Cron** | **Replaced / Unknown** | Vercel deployment had zero exposed cron definitions (`vercel-baseline.txt`); scheduling moved to WSL2 systemd timers (`shiv-gpu-*`, `v7-*`, plus disabled `shiv-collector.timer` / `shiv-master-push.timer`) & n8n schedules. Authoritative external Vercel cron UI check: **Unknown** (live=false). |
| **Environment Configuration** | **Replaced** | ServerOS `.env` (`/var/lib/serveros/apps/sasta-tengo/*.env`) manages all `29` runtime env variables locally; `scripts/hosting/build-target.mjs` explicitly excludes `.vercel`. |
| **Deployment Automation / GitHub Integration** | **Still Required (Pending Disconnection Decision)** | Vercel project GitHub integration remains connected/paused cleanly (`live=false`). Self-hosted deploys are executed manually/via ServerOS Compose (`Dockerfile`). |
| **Webhook Destinations** | **Replaced (Action Needed on `push_snapshot.py`)** | Active n8n / webhook URLs point to `n8n.shivpatel.in` or `studio.shivpatel.in`, except disabled host script `/opt/shiv-control/push_snapshot.py` still pointing to `www.shivpatel.in`. |
| **Historical Media Export** | **Replaced (Archived Offline)** | `36` historical Studio photos and `3` project assets archived safely in encrypted snapshots (verified `3/3` in current live `media/projects/` and `36/36` in isolated recovery archive); raw original Vercel project dashboard inspection remains **Unknown / HTTP 402**. |

---

## 2. Disconnection Readiness Conclusion

- **Application Runtime Readiness to Operate Without Vercel**: **YES (PASS)** — zero runtime Vercel/Blob SDK code exists in Next.js app or `package.json`.
- **Safe Pre-Disconnection Prerequisites**:
  1. Update `/opt/shiv-control/push_snapshot.py` target URL away from `www.shivpatel.in` to `https://studio.shivpatel.in/api/control-room/snapshot` (or `http://127.0.0.1:13003`).
  2. Confirm whether `vercel-deployments.txt` / historical Vercel project environment exports need final archival review before removing DNS fallback/GitHub hook.
  3. Obtain explicit separate operator approval before disconnecting Vercel or removing its GitHub app link.
