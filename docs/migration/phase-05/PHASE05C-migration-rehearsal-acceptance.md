# Phase 5C — Isolated Production Migration Rehearsal Acceptance Report

- **Date (UTC)**: `2026-12-10`
- **Repository**: `/home/patelsastatengo/projects/sasta-db14-final`
- **Branch**: `fix/phase5-audit-remediation`
- **Baseline Checkpoint**: `2258a2e4d86c57cf24afd41497ce86c0fbb13f45`
- **Backup Rehearsed**: `/home/patelsastatengo/server-recovery/sasta-tengo/phase5b-20261210T042934Z` (and verified E: copy `/mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z`)
- **Isolated Rehearsal Result**: **PASS**
- **Production Deployment Recommendation**: **CONDITIONAL GO (NO-GO UNTIL OPERATOR PREREQUISITES & SEPARATE APPROVAL ARE MET)**

---

## 1. Executive Summary & Task Scorecard

| Task | Scope | Result | Summary Evidence |
| :--- | :--- | :--- | :--- |
| **1** | Baseline audit | **PASS** | Verified checkpoint `2258a2e4d86c57cf24afd41497ce86c0fbb13f45`, `SHA256SUMS` (`4/4 OK`), read-only prod container snapshot (`shiv-master-mysql`, `serveros-sasta-tengo-app-1`, `postgres_shared`, `n8n`, `traefik`), and static SQL safety audit across `022`–`040`. |
| **2** | Isolated production clone | **PASS** | Restored `41` production tables into `p5c_cloned_prod` on `--internal` Docker network `p5c-net-20261210T044800Z` + ephemeral volume `p5c-mysql-vol-20261210T044800Z` + isolated media directory (`3/3` SHA-256 `OK`). Zero prod mounts. |
| **3** | Database migration rehearsal | **PASS** | Applied `022`–`040` (`2,851 ms`) and identified missing `020`–`021` on prod clone (`+65 ms` -> `2,916 ms` total). Final upgraded DB reached `101` InnoDB tables matching all `93` fresh Phase 5 tables + `8` existing `studio_*` tables (`onlyFreshTables: []`, `idxDiffFreshOnly: []`), `0` data loss, `CHECK TABLE` `OK`. |
| **4** | Application deployment rehearsal | **PASS** | Built `Dockerfile` candidate image (`62s`, `LABEL_REV=2258a2e4d86c57cf24afd41497ce86c0fbb13f45`, `sha256:40fa6212...`). Started isolated write (`MIGRATION_READ_ONLY=0`) and read-only (`MIGRATION_READ_ONLY=1`) containers; both reported `healthy`. |
| **5** | Functional, security & browser verification | **PASS** | `npm test` (`510 pass / 0 fail`); integrated API/security/functional suite (`66/66` assertions PASS); headless Chromium CDP (`18` routes, `17/17` nav links, `48/48` light/dark responsive viewport checks, `0` page errors, `0` unexpected 5xx, `xssTriggered: false`). External collector unseeded (`503` reported honestly). |
| **6** | Performance & reliability | **PASS** | Single-request reads `3.02`–`17.44 ms`; `60` concurrent requests @10 (`0` errors, `250 ms` wall, `p50=34.31 ms`, `p95=43.55 ms`, `p99=44.68 ms`); app restart (`7s`), DB restart & reconnect (`5s`), `0` unhandled log errors. |
| **7** | Rollback rehearsal | **PASS** | Restored original encrypted backup into `p5c_rollback_test` (`41` tables, `CHECK TABLE` `41/41 OK`, `3/3` media SHA-256 `OK`) and verified previous image `serveros-sasta-tengo-app:latest` (`200` on public & admin endpoints) in `4` seconds. |
| **8** | Acceptance, cleanup & checkpoint | **PASS** | Created this report; removed all `p5c-*` containers/network/volume/image tag and staging dir; verified all prod containers retain exact baseline start timestamps. |

---

## 2. Critical Migration Finding (Why Rehearsal Mattered)

1. **Production DB Pre-Dates `020` & `021`**:
   - The restored production backup (`shiv_master_local`, `41` tables) did **not** yet include [020-master-notification-reads.sql](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/020-master-notification-reads.sql) (`next_master_notification_reads`) or [021-master-project-order-index.sql](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/021-master-project-order-index.sql) (`projects.md01_projects_updated`).
   - Running only `022`–`040` produced `100` tables and flagged `next_master_notification_reads` + `md01_projects_updated` in schema diff against `p5c_fresh_ref`.
   - Applying **`020` and `021` before `022`–`040`** resolved all missing objects (`101` tables total = `93` Phase 5 tables + `8` existing SHIV OS Studio tables `studio_album_photos`, `studio_albums`, `studio_drafts`, `studio_job_events`, `studio_jobs`, `studio_photos`, `studio_post_history`, `studio_settings`).
   - Production cutover runbooks **MUST execute `020` through `040` sequentially** (not `022`–`040` alone).

2. **Non-Idempotent `ALTER` / `CREATE INDEX` Migrations (`021`, `022`, `024`, `027`, `028`)**:
   - During re-execution testing on the already-upgraded `p5c_cloned_prod`:
     - **`16` scripts are idempotent (`CREATE TABLE IF NOT EXISTS`)**: `020`, `023`, `025`, `026`, `029`–`040`.
     - **`5` scripts are single-run without external tracking**:
       - `021`: `ER_DUP_KEYNAME` (`Duplicate key name 'md01_projects_updated'`)
       - `022`: `ER_DUP_FIELDNAME` (`Duplicate column name 'is_manual'`)
       - `024`: `ER_DUP_FIELDNAME` (`Duplicate column name 'contact_id'`)
       - `027`: `ER_DUP_FIELDNAME` (`Duplicate column name 'project_id'`)
       - `028`: `ER_DUP_FIELDNAME` (`Duplicate column name 'workspace_id'`)
   - None of the failed re-runs altered existing rows (`rerunCountDiffs: []`, `rerunHashDiffs: []`, `checkTableBad: 0`), but production cutover scripts must record executed migrations cleanly rather than blindly re-running `021`/`022`/`024`/`027`/`028`.

---

## 3. Task 1 & 2 — Baseline Container Snapshot & Clone Verification

Baseline production containers read-only (`docker inspect`), re-verified identical after cleanup:
- `shiv-master-mysql` (`mysql:8.4`, `running`, started `2026-12-05T10:55:22.775805507Z`)
- `serveros-sasta-tengo-app-1` (`serveros-sasta-tengo-app` `sha256:785c6ae5...`, `healthy`, started `2026-12-09T05:44:41.873309827Z`)
- `postgres_shared` (`pgvector/pgvector:pg16`, `healthy`, started `2026-12-05T12:35:23.265375475Z`)
- `n8n` (`docker.n8n.io/n8nio/n8n:latest`, `running`, started `2026-12-05T10:55:22.782122345Z`)
- `traefik` (`traefik:3.7.13`, `running`, started `2026-12-05T10:55:22.712625698Z`)

Pre-upgrade non-empty table counts in `p5c_cloned_prod` (`41` tables):
`studio_photos=8`, `experience=3`, `projects=3`, `project_types=3`, `project_automation_drafts=3`, `next_rate_limits=2`, `next_booking_mutex=1`, `next_dashboard_preferences=1`, `next_sessions=1`, `studio_drafts=1`, `users=1` (all preserved with `0` count changes and `0` row SHA-256 changes after migration).

---

## 4. Task 3 — Migration Timing Table (`020`–`040`, Total `2,916 ms`)

| Migration | Status | Statements | Time |
| :--- | :--- | ---: | ---: |
| `020-master-notification-reads.sql` | PASS | 1 | 35 ms |
| `021-master-project-order-index.sql` | PASS | 1 | 30 ms |
| `022-crm-manual-contacts.sql` | PASS | 1 | 76 ms |
| `023-crm-sales-leads.sql` | PASS | 3 | 141 ms |
| `024-crm-appointments.sql` | PASS | 2 | 135 ms |
| `025-crm-notes.sql` | PASS | 1 | 42 ms |
| `026-crm-automation.sql` | PASS | 1 | 67 ms |
| `027-md03-tasks.sql` | PASS | 6 | 284 ms |
| `028-md04-projects.sql` | PASS | 5 | 260 ms |
| `029-md05-experience.sql` | PASS | 1 | 40 ms |
| `030-md06-gaming-studio.sql` | PASS | 2 | 85 ms |
| `031-md08-job-hunter.sql` | PASS | 4 | 175 ms |
| `032-md09-master-settings.sql` | PASS | 1 | 32 ms |
| `033-md10-idea-vault.sql` | PASS | 7 | 313 ms |
| `034-md11-knowledge-base.sql` | PASS | 4 | 168 ms |
| `035-md12-ai-model-lab.sql` | PASS | 5 | 181 ms |
| `036-md15-prompt-library.sql` | PASS | 5 | 195 ms |
| `037-md13-business-hub.sql` | PASS | 5 | 208 ms |
| `038-md14-personal-roadmap.sql` | PASS | 7 | 290 ms |
| `039-md16-server-control.sql` | PASS | 2 | 72 ms |
| `040-md17-automation-center.sql` | PASS | 2 | 82 ms |

*(Legacy type note: `appointments.request_data`, `experience.highlights/technologies`, and `projects.gallery/technologies` use MySQL `longtext` + `CHECK (json_valid(...))` in production dump vs native `json` column type in `000-fresh-portfolio.sql`; JSON query semantics remain compatible in MySQL 8.4.)*

---

## 5. Task 4, 5 & 6 — Application, Security, Browser & Performance Evidence

- **Candidate Build**: `sasta-tengo:phase5c-rehearsal` built from `Dockerfile` in `62s` (`IMAGE_ID=sha256:40fa621208694b0486cd027b00e7ff0b394671363b685c7596565d6f61e2e1cb`, `LABEL_REV=2258a2e4d86c57cf24afd41497ce86c0fbb13f45`).
- **Regression Suite (`npm test`)**: **`510 pass / 0 fail`** (`2,314.46 ms`).
- **Integrated API & Security Suite (`66/66` assertions PASS)**:
  - Unauthenticated access blocked (`401`, `Cache-Control: private, no-store`) across `/api/overview` and `21` `/api/admin/*` routes.
  - Cross-origin `POST` rejected (`403`); read-only twin (`MIGRATION_READ_ONLY=1`) blocked writes (`503`).
  - Public routes preserved cloned baseline (`GET /api/v1/projects` -> `200`, `3` rows; `GET /api/v1/experience` -> `200`, `3` rows; isolated media `GET /api/media/projects/01509b66...jpg` -> `200`).
  - Synthetic writes inside `p5c_cloned_prod` succeeded for CRM contact, sales lead, task + subtask, appointment (`MAIL_DELIVERY_ENABLED=0`), and synthetic automation run (`201`, `synthetic_only: true`), while non-synthetic workflow trigger was blocked (`403`).
  - **Honest External/Mocked Boundary**: `GET /api/overview` returned expected `503 Waiting for the PC status collector.` because the isolated network did not run a live PC collector feed. Live AI model inference (`MD-12`), live email (`MAIL_DELIVERY_ENABLED=0`), and live n8n/WhatsApp integrations remain disabled/unverified in isolated staging.
- **Chromium Browser Acceptance (CDP + SwiftShader WebGL)**:
  - `18` routes rendered (`/` + all `17` `/dashboard*` routes); `17` active nav links, `0` planned placeholders.
  - `P5C Synthetic Task` confirmed rendered in `/dashboard/tasks`.
  - `48/48` layout checks passed (`6` representative routes × `4` viewports `360x800`, `768x900`, `1440x960`, `1920x1080` × `light` & `dark` themes, `0` horizontal overflow).
  - `0` page exceptions, `0` unexpected 5xx responses, `xssTriggered: false`.
  - *(Note: initial `--disable-gpu` headless run threw a WebGL context error on `/`; switching Chromium flags to SwiftShader ANGLE confirmed clean 3D rendering.)*
- **Performance & Concurrency**:
  - Single-request read latency range: `3.02 ms` (`/api/v1/projects`) to `17.44 ms` (`/api/admin/master-search?q=Legacy`), improving on or matching prior `PHASE05-final-acceptance.md` (`13`–`47 ms`) baseline.
  - `60` concurrent requests (`batchConcurrency: 10`): `0` errors in `250 ms` wall time (`p50=34.31 ms`, `p95=43.55 ms`, `p99=44.68 ms`, `max=44.68 ms`), consistent with `FIX06-final-acceptance.md` (`p95=38.34 ms`, `p99=44.07 ms`).
  - Container stats (`docker stats --no-stream`): `p5c-mysql` `501 MiB` (`0.32%` CPU); `p5c-app-write` `91.29 MiB` (`0.01%` CPU); `p5c-app-ro` `54.82 MiB` (`0.00%` CPU, `0.17%` MEM).
- **Restart & Recovery**:
  - Candidate app restart recovered `healthy` in `7s` (`Next.js Ready in 141ms`), preserving synthetic records.
  - MySQL restart recovered in `5s`; candidate app reconnected automatically (`GET /api/admin/master-kpis` -> `200`).
  - App logs (`APP_W`, `APP_R`): `0` unhandled errors, `0` leaked credentials.

---

## 6. Task 7 — Rollback Rehearsal (`4` Seconds Measured)

Verified rollback runbook executed against `p5c_rollback_test` (`41` tables) + `rollback_media/` + prior image `serveros-sasta-tengo-app:latest`:
```bash
node scripts/phase4/backup-crypto.mjs decrypt "$KEY_FILE" "$BACKUP_DIR/master.sql.gz.gcm" /tmp/master.sql.gz
node scripts/phase4/backup-crypto.mjs decrypt "$KEY_FILE" "$BACKUP_DIR/media.tar.gz.gcm" /tmp/media.tar.gz
gzip -dc /tmp/master.sql.gz | docker exec -i "$DB_CTR" mysql -u root "$RB_DB"
tar --no-same-owner --no-same-permissions -xzf /tmp/media.tar.gz -C "$RB_MEDIA"
```
- Restored schema: `41` InnoDB tables, `CHECK TABLE` `41/41 OK`, media SHA-256 `3/3 OK`.
- Booted previous image `serveros-sasta-tengo-app:latest` against restored `p5c_rollback_test`: total decrypt + DB restore + media extract + app ready elapsed **`4s`** (`ROLLBACK_RECOVERY_TOTAL_SECONDS=4`).
- Verified prior app endpoints: `GET /api/v1/projects` (`200`, `3` rows), `GET /api/v1/experience` (`200`, `3` rows), `GET /api/media/projects/...` (`200`), `GET /api/admin/projects` (`200`), `GET /api/admin/stats` (`200`).

---

## 7. Production Deployment Recommendation: **CONDITIONAL GO (HOLD FOR APPROVAL)**

The Phase 5 application build and `020`–`040` schema upgrade succeed cleanly with full rollback recoverability in isolated staging. **Do not auto-deploy yet.** Production cutover requires explicit operator sign-off on these 4 gates:
1. **Migration Sequence**: Execute `020` and `021` **before** `022`–`040` on `shiv_master_local` (not `022`–`040` alone), once per environment (avoid blind re-runs of `021`/`022`/`024`/`027`/`028`).
2. **Fresh Cutover Backup**: Capture and checksum a fresh encrypted production backup immediately before applying `020`–`040`.
3. **Runtime Flag Governance**: Explicitly confirm production `MIGRATION_READ_ONLY` (`1` vs `0`) in ServerOS deploy env (note Dockerfile defaults to `1`, whereas running prod currently uses `0`).
4. **Live Integration Validation Post-Deploy**: Verify live PC status collector push (`next_control_snapshot`), optional local AI runtime endpoint registration (`MD-12`), and authorized Gaming V7/n8n read-only feeds after approved cutover.
