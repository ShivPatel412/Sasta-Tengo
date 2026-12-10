# Phase 5E — Production Cutover Runbook (Prepared Only — Do Not Execute Automatically)

- **Target Environment**: ServerOS (`serveros-sasta-tengo-app-1`) + `shiv-master-mysql` (`shiv_master_local`)
- **Required Sequence**: Must follow explicit operator GO decision and every prerequisite in [PHASE05D-production-readiness-acceptance.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-05/PHASE05D-production-readiness-acceptance.md).

---

## Step-by-Step Cutover Procedure

### Step 1 — Final Operator Approval
- Confirm written sign-off covering target commit hash, maintenance window start time, `MIGRATION_READ_ONLY` transition schedule (`1` -> verify -> `0`), and rollback owner.

### Step 2 — Temporary Production Write Freeze & Backup Waiver
- Set `MIGRATION_READ_ONLY=1` in the active ServerOS environment (`/var/lib/serveros/apps/sasta-tengo/*.env`) while leaving existing container running briefly so no bookings/contacts modify `shiv_master_local` during migration.
- Verify public reads continue returning `200` and mutating public/admin calls return `503`.

### Step 3 — Pre-Cutover Backup (`OPERATOR WAIVED — REUSING VERIFIED 5B/5C EVIDENCE`)
- **Operator Waiver**: Additional pre-cutover encrypted backup creation is **OPERATOR WAIVED — REUSING VERIFIED 5B/5C EVIDENCE** (not `PASS`). Reuse intact verified Phase 5B snapshot `/home/patelsastatengo/server-recovery/sasta-tengo/phase5b-20261210T042934Z` and secondary copy `/mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z` with local recovery key `/home/patelsastatengo/.config/sasta-tengo/backup-keys/phase5b-20261210T042934Z.key` (`chmod 600`, dir `700`). Do NOT delete existing backups or keys.
- **Key Protection & Escrow Waiver Notice**: Independent off-host recovery-key escrow remains **DEFERRED — OPERATOR ACCEPTED RISK** (operator explicitly accepts same-host physical risk). Never store key bytes in `/var/lib/serveros/`, Git, logs, backups, or unencrypted terminals.

### Step 4 — Backup Verification (`OPERATOR WAIVED — REUSING VERIFIED 5B/5C EVIDENCE`)
- **Operator Waiver**: Repeated SHA256, authenticated decryption, and isolated restoration testing are **OPERATOR WAIVED — REUSING VERIFIED 5B/5C EVIDENCE** (not `PASS`). Confirm file presence on WSL primary, `E:` secondary, and `~/.config/sasta-tengo/backup-keys/` (`mode 600`) without modifying or deleting files.

### Step 5 — Preserve Current Production Docker Image
```bash
docker tag serveros-sasta-tengo-app:latest serveros-sasta-tengo-app:pre-phase5-rollback-<UTC_TS>
```
- Verify `docker image inspect serveros-sasta-tengo-app:pre-phase5-rollback-<UTC_TS> --format '{{.Id}}'` succeeds before building candidate.

### Step 6 — Sequential Migration Execution (`020`–`040` with Ledger)
1. Build candidate image cleanly (with `SOURCE_REVISION`):
   ```bash
   docker build --build-arg SOURCE_REVISION="<APPROVED_SHA>" -t sasta-tengo:phase5-cutover-<UTC_TS> .
   ```
2. Inspect read-only migration plan against `shiv_master_local` using ephemeral container on `sasta-db-net`:
   ```bash
   docker run --rm --network sasta-db-net \
     -e DB_HOST=shiv-master-mysql -e DB_PORT=3306 -e DB_NAME=shiv_master_local \
     -e DB_USER=sasta_app -e DB_PASSWORD="$DB_PASSWORD" -e DB_SSL=false \
     sasta-tengo:phase5-cutover-<UTC_TS> \
     node scripts/apply-migrations.mjs --plan --from 020 --to 040
   ```
3. Record pre-020 ledger baseline and apply `020` through `040` in strict order:
   ```bash
   docker run --rm --network sasta-db-net \
     -e MIGRATION_EXECUTION_APPROVED=1 \
     -e DB_HOST=shiv-master-mysql -e DB_PORT=3306 -e DB_NAME=shiv_master_local \
     -e DB_USER=sasta_app -e DB_PASSWORD="$DB_PASSWORD" -e DB_SSL=false \
     sasta-tengo:phase5-cutover-<UTC_TS> \
     node scripts/apply-migrations.mjs --baseline-pre-020 --apply --from 020 --to 040
   ```
- Wait for `"applied"` array containing all `21` IDs (`020`..`040`). If interrupted/failed, do **NOT** retry blindly; inspect `next_schema_migrations` (`status`, `applied_statements`, `error_message`), validate DB objects, or roll back via Step 13.

### Step 7 — Candidate Application Deployment (Read-Only Stage First)
- Keep `MIGRATION_READ_ONLY=1`, `MAIL_DELIVERY_ENABLED=0`, `PROJECT_AUTOMATION_AUTO_PUBLISH=0`, `WORKSPACE_ALLOW_MIGRATION=0`, `PROJECT_ALLOW_MIGRATION=0` set cleanly.
- Tag/deploy `sasta-tengo:phase5-cutover-<UTC_TS>` via ServerOS compose (`serveros-sasta-tengo-app-1`) cleanly without touching `shiv-master-mysql`, `postgres_shared`, `n8n`, `traefik`, or `cloudflared`.

### Step 8 — Health and Readiness Verification
- Wait for `docker inspect --format '{{.State.Health.Status}}' serveros-sasta-tengo-app-1` == `healthy`.
- Verify `curl -fsS -I http://127.0.0.1:13003/` and `curl -fsS http://127.0.0.1:13003/api/v1/projects` return `200` cleanly.

### Step 9 — Lightweight Read-Only Smoke Tests (Zero Side Effects)
- **Operator Waiver**: Repeating the full 520-test suite, comprehensive browser matrix, load testing, and recovery rehearsal is **OPERATOR WAIVED — REUSING VERIFIED 5B/5C/5DR EVIDENCE** (not `PASS`). Perform lightweight production smoke checks only:
  - Unauthenticated `GET /api/admin/server/overview` returns `401` + `Cache-Control: private, no-store`.
  - Sign into `https://studio.shivpatel.in/dashboard`, confirm dashboard loads, DB connectivity & existing `3` projects / `8` Studio photos visible, homepage + media respond `200`, and `next_schema_migrations` ledger is consistent with zero critical application errors.

### Step 10 — Approved Write-Mode Activation
- Upon clean read-only smoke verification, flip `MIGRATION_READ_ONLY=0` (keeping `MAIL_DELIVERY_ENABLED=0` and `PROJECT_AUTOMATION_AUTO_PUBLISH=0` unless separately authorized) and recreate `serveros-sasta-tengo-app-1` cleanly.

### Step 11 — Live Integration Verification (Separate Explicit Steps)
- **PC Collector (`MD-16`)**: Apply ONLY after explicit authorization to enable collector services: install repaired [push_snapshot.py](file:///home/patelsastatengo/projects/sasta-db14-final/deployment/phase5/shiv-control/push_snapshot.py) to `/opt/shiv-control/push_snapshot.py`, configure matching `CONTROL_ROOM_PUSH_KEY` (`openssl rand -hex 32`) in ServerOS app env and `/var/lib/shiv-control/master-push.env` ([master-push.env.example](file:///home/patelsastatengo/projects/sasta-db14-final/deployment/phase5/shiv-control/master-push.env.example)), set `CONTROL_ROOM_PUSH_URL=https://studio.shivpatel.in/api/control-room/snapshot`, install/enable updated [shiv-master-push.service](file:///home/patelsastatengo/projects/sasta-db14-final/deployment/phase5/systemd/shiv-master-push.service) & timers (`shiv-collector.timer`, `shiv-master-push.timer`), and confirm `GET /api/overview` switches from `503` to `200`.
- **n8n `JOB-01` Repair**: Preserve all existing n8n workflows; import repaired HTTP URLs (`https://studio.shivpatel.in/api/job-hunter/...`) from [JOB-01-Discover-repaired.json](file:///home/patelsastatengo/projects/sasta-db14-final/deployment/phase5/n8n/JOB-01-Discover-repaired.json) into `E25st6cd3sl4pa2r` ONLY on explicit workflow-modification approval without modifying unrelated workflows.
- **Automated Daily Backups**: Install & enable [sasta-daily-backup.timer](file:///home/patelsastatengo/projects/sasta-db14-final/deployment/phase5/systemd/sasta-daily-backup.timer) ONLY on explicit timer-enablement approval.
- **Gaming V7 & Local AI**: Preserve Gaming V7's disabled processing state and keep Local AI deferred without installing models or starting GPU workloads.
- **Historical Quarantine**: Keep `/home/patelsastatengo/server-recovery/sasta-tengo/quarantine-historical-20261210` untouched; defer historical reconciliation until post-deployment sign-off.

### Step 12 — Post-Cutover Monitoring
- Monitor `docker logs --since 10m serveros-sasta-tengo-app-1`, HTTP 5xx rates, MySQL connections (`SHOW STATUS LIKE 'Threads_connected'`), and Traefik/Cloudflare responses for >= `15` minutes.

### Step 13 — Rollback Triggers & Recovery Procedure (`~4s` Verified Baseline)
- **Immediate Rollback Triggers**:
  - Container fails `healthy` or crashes repeatedly (`>2` restarts).
  - Unexplained HTTP 5xx on public `/`, `/api/v1/projects`, `/api/v1/experience`, `/api/media/*`, or admin auth breakage.
  - Partial/corrupted schema state cannot be safely resolved cleanly.
- **Fast Application-Only Rollback** (safe when `020`–`040` schema additions have not altered/broken legacy tables):
  1. Freeze writes (`MIGRATION_READ_ONLY=1`).
  2. Export any new post-cutover rows created since `<CUTOVER_TS>` (Step 14).
  3. Retag `serveros-sasta-tengo-app:pre-phase5-rollback-<UTC_TS>` -> `serveros-sasta-tengo-app:latest` and re-up `serveros-sasta-tengo-app-1`.
- **Full DB + Media Backup Rollback** (when full pre-cutover state restoration is required):
  1. Preserve post-cutover rows (Step 14).
  2. Decrypt pre-cutover `master.sql.gz.gcm` + `media.tar.gz.gcm` using the separate local `mode 600` recovery key under `/home/patelsastatengo/.config/sasta-tengo/backup-keys/` (`backup-crypto.mjs decrypt`).
  3. Restore `shiv_master_local` from `master.sql` (target pre-cutover database) and extract `media.tar.gz`, verify `CHECK TABLE` + media SHA-256, and start `serveros-sasta-tengo-app:pre-phase5-rollback-<UTC_TS>`.

### Step 14 — Preserve Post-Cutover Records During Any Rollback
- Before restoring pre-cutover `master.sql`, dump any rows created after `<CUTOVER_START_UTC>` from `contacts`, `appointments`, `next_crm_*`, `next_workspace_tasks`, `next_task_*`, `next_project_*`, `next_ideas`, `next_kb_*`, `next_businesses`, `next_personal_*`, `next_master_*`, and any new media uploads in `/home/patelsastatengo/server-data/sasta-tengo/media/` into an encrypted quarantine bundle so zero user/operator records entered post-cutover are lost during rollback.
