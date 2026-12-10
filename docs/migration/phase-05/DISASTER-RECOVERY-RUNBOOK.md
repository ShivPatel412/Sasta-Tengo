# Sasta-Tengo Disaster Recovery Runbook

- **As-Of Date (UTC)**: `2026-12-10`
- **Verified Encryption Format**: `STP4GCM1` AES-256-GCM ([backup-crypto.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-crypto.mjs))
- **Verified Backups**:
  - Primary: `/home/patelsastatengo/server-recovery/sasta-tengo/phase5b-20261210T042934Z`
  - Secondary: `/mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z`
- **Key Storage & Escrow Status**: Local 32-byte `.key` files (`mode 600`) in `/home/patelsastatengo/.config/sasta-tengo/backup-keys/` (`mode 700`), strictly separate from backup directories (`~/server-recovery/` & `/mnt/e/ServerBackups/`). Independent off-host escrow: **DEFERRED — OPERATOR ACCEPTED RISK** (future infrastructure improvement; same-host recovery risk accepted while external encrypted hardware/storage is unavailable).

---

## 1. Provisional RPO & RTO (Honest Rehearsal vs Production Estimate)

- **Measured Isolated Recovery Time (Phase 5B & 5C)**: Decrypt (`master.sql.gz.gcm` + `media.tar.gz.gcm`) -> restore `41` InnoDB tables -> extract verified media -> start prior image `serveros-sasta-tengo-app:latest`: **`4` seconds** for rollback dataset (`9.5 KB` compressed SQL, `205 KB` compressed media).
- **Estimated Production RTO** (with human verification, cutover backup export if needed, compose re-up, and health probe startup): **`5–15 minutes`** for app/DB/media recovery on existing host; **`1–4 hours`** for WSL2 rebuild from `E:\` secondary backup + preserved key (note full OS/physical-host loss recovery assumes the key store in WSL2 `~/.config` or future off-host backup survives).
- **Current RPO**: **Manual / Unscheduled** (automated scheduled backups are not active yet; RPO equals time since last manual verified `backup-create.sh` run — currently `phase5b-20261210T042934Z`). Target once daily timer approved: **`<= 24 hours`**.

---

## 2. Failure Scenarios & Verified Recovery Procedures

### A. Application Container Failure / Bad Release
1. Set `MIGRATION_READ_ONLY=1` if emergency stabilization is needed.
2. Export any records created after cutover (see [PHASE05E-production-cutover-runbook.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-05/PHASE05E-production-cutover-runbook.md) Step 14).
3. Retag preserved fallback image (`serveros-sasta-tengo-app:pre-phase5-rollback-<TS>` -> `serveros-sasta-tengo-app:latest`) and restart `serveros-sasta-tengo-app-1` cleanly (`docker compose up -d app`).
4. Verify `GET http://127.0.0.1:13003/` -> `200`, `GET /api/v1/projects` -> `200`.

### B. Database Failure / Corruption (`shiv-master-mysql`)
1. Verify `(cd <BACKUP_DIR> && sha256sum -c SHA256SUMS)` (`4/4 OK`).
2. Test restore into disposable container first using [verify-phase5b-backup.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase5/verify-phase5b-backup.sh) + the corresponding `mode 600` `.key` file.
3. Freeze app (`MIGRATION_READ_ONLY=1`), export any surviving newer rows if `shiv-master-mysql` is readable, decrypt `master.sql.gz.gcm`, import into target `shiv_master_local`, run `CHECK TABLE` across all tables.

### C. Database Migration Failure (`020`–`040`)
1. Inspect `next_schema_migrations` (`id, status, applied_statements, total_statements, error_message`).
2. If interrupted mid-statement without schema corruption: verify statement state and resume with explicit `--recover`:
   `MIGRATION_EXECUTION_APPROVED=1 node scripts/apply-migrations.mjs --apply --from 020 --to 040 --recover`
3. If unrecoverable schema corruption occurred: **preserve post-cutover rows**, restore pre-cutover encrypted backup (`master.sql.gz.gcm`), and roll back app container image.

### D. Lost or Corrupted Application Media (`/home/patelsastatengo/server-data/sasta-tengo/media`)
1. Verify `sha256sum -c SHA256SUMS` on `media.tar.gz.gcm`.
2. Decrypt and inspect tarball for traversal (`tar -tzf media.tar.gz | grep -E '^/|(^|/)\.\.(/|$)'` must be empty, `0` symlinks).
3. Extract with `--no-same-owner --no-same-permissions` and validate `sha256sum -c media-before.txt`.

### E. Docker / WSL2 / Windows Restart / SSD Failure
- **Windows / WSL2 Restart**: `serveros-sasta-tengo-app-1` (`unless-stopped`), `shiv-master-mysql`, `n8n`, `traefik`, and `cloudflared` auto-recover once Docker Desktop / WSL2 boots cleanly; verify `docker ps` + `/api/v1/projects` + `https://studio.shivpatel.in`.
- **WSL2 `.vhdx` Loss or OS SSD Failure**: Secondary encrypted backup lives physically on `E:\ServerBackups\Projects\sasta-tengo\`. Provision Ubuntu WSL2 + Docker, install Node/MySQL 8.4, obtain the preserved `.key` (`DEFERRED — OPERATOR ACCEPTED RISK` while external off-host key escrow is pending; requires recovering `.config/sasta-tengo/backup-keys/` or future external escrow), verify `SHA256SUMS`, restore `master.sql.gz.gcm` + `media.tar.gz.gcm` + `source.tar.gz.gcm` + redacted `runtime.json.gz.gcm` layout.

### F. Cloudflare Tunnel / n8n / PC Collector Failure
- **Cloudflare Tunnel (`cloudflared`)**: Inspect `systemctl status cloudflared`; confirm `http://127.0.0.1:13003/` responds locally first before restarting `cloudflared` (never alter Worker apex routes for a Studio tunnel outage).
- **n8n Integration Failure**: App fails closed cleanly (`503`/`409`) without losing core Studio/CRM functionality; inspect n8n container & `UWCIZeLCvuUGM9uC` execution logs read-only.
- **PC Collector Failure**: `/api/overview` degrades cleanly to `503 Waiting for the PC status collector.` without disrupting public website or core CRM/Tasks/Projects DB modules.
