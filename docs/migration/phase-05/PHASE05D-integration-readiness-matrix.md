# Phase 5D — Migration Safety Evidence, Integration Readiness & Security Matrix

- **Date (UTC)**: `2026-12-10`
- **Repository Revision Under Verification**: Working checkpoint implementing `lib/migration-runner.mjs`, `scripts/apply-migrations.mjs`, `tests/migration-runner.test.mjs`, and `tests/phase5d-migration-safety.mjs`
- **No Production Modifications**: All live host and n8n inspections were read-only; all mutation/migration/concurrency tests ran in isolated ephemeral Docker `mysql:8.4` environments.

---

## 1. Migration Safety Implementation & Test Evidence (Task 1)

Implemented [migration-runner.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/lib/migration-runner.mjs) and [apply-migrations.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/apply-migrations.mjs) with ledger table `next_schema_migrations`.

### Guaranteed Safety Properties
- **Advisory Session Locking (`GET_LOCK('sasta_schema_migration')`)**: Persists across MySQL DDL implicit commits and blocks overlapping runs (`lockTimeoutSec`).
- **Pre-020 Baseline Recording (`--baseline-pre-020`)**: Validates all `11` required pre-020 tables exist before recording `000`–`019` (`14` files) in `next_schema_migrations`.
- **Sequential Gap Prevention**: Refuses to apply `022`..`040` if `020` or `021` (or any prior migration) is not marked `'applied'`.
- **SHA-256 Checksum Integrity**: Verifies on-disk SQL digest before applying and fails loudly if any `'applied'` migration file changes.
- **Per-Statement Progress & Implicit DDL Recovery (`--recover`)**: Updates `applied_statements` before and after each statement so crashes mid-DDL leave `status='applying'` or `'failed'`; refuses silent skips without `--recover`, validates `information_schema` preconditions/unledgered conflict guards (`absentBefore`), and verifies table/column/index postconditions on completion.

### Test Results (`tests/migration-runner.test.mjs` & `tests/phase5d-migration-safety.mjs`)
- **Unit Suite**: `4/4 PASS` (manifest sequence `020 -> 021 -> 022..040`, SQL comment splitting, advisory lock contention rejection, tampered checksum & sequential/interrupted refusal).
- **Isolated MySQL 8.4 Integration Suite (`tests/phase5d-migration-safety.mjs`)**:
  - `cleanInstall`: `000`–`040` on empty DB -> **`94` tables** (`93` app + `next_schema_migrations`), `35` applied.
  - `prodSnapshotUpgrade`: Restored encrypted `41`-table snapshot -> `baselinePre020` (`14` baseline rows) -> `applyMigrations('020', '040')` (`21` applied) -> **`102` tables**, `0` data loss (`projects=3`, `studio_photos=8`).
  - `repeatedExecution`: Re-running `020`–`040` -> **`0` applied, `21` skipped**, zero duplicate DDL errors.
  - `tamperDetection`: Modified `023` comment -> **blocked with `Checksum mismatch`**.
  - `concurrentLock`: Concurrent session holding `GET_LOCK` -> **blocked cleanly (`another migration run is active`)**.
  - `interruptedRecovery`: Simulated crash after DDL implicit commit of `027` stmt 0 -> default run **refused (`Interrupted/partial migration`)**; `--recover` cleanly finished `027`–`040` (**`14` applied, `102` tables**, all postconditions passed).
  - `unledgeredGuard`: Adding unledgered column `contacts.is_manual` cleanly triggered **`Unledgered state guard failed for 022`**.

---

## 2. ServerOS Deterministic Deployment Configuration (Task 3)

Verified read-only against live `serveros-sasta-tengo-app-1` (`dfb7fd519b18...`), [compose.yaml](file:///home/patelsastatengo/projects/sasta-db14-final/compose.yaml), and `/etc/cloudflared/config.yml`:

| Setting | Observed Live Prod (`serveros-sasta-tengo-app-1`) | Deterministic Target Specification |
| :--- | :--- | :--- |
| Image / Label | `serveros-sasta-tengo-app` (`sha256:785c6ae5...`, rev `unknown`) | Rebuild via `Dockerfile` with `--build-arg SOURCE_REVISION=<commit>` |
| Restart Policy & Limits | `unless-stopped`, `NanoCpus=2000000000` (`2.0`), `MemoryBytes=2147483648` (`2048m`), `no-new-privileges:true` | Keep identical (`compose.yaml`) |
| Loopback & Tunnel | `127.0.0.1:13003 -> 3000/tcp`; Cloudflared routes `studio.shivpatel.in -> http://127.0.0.1:13003` | Keep identical; zero direct external port bindings |
| Networks & Media Mount | `sasta-db-net` (`shiv-master-mysql`), `serveros-sasta-tengo_frontend`; `/home/patelsastatengo/server-data/sasta-tengo/media -> /app/media` (`RW`) | Keep identical |
| Healthcheck | Compose CMD `fetch` on `/`, `/api/v1/projects`, `/api/v1/services` (`30s` interval) | Keep compose healthcheck (note Dockerfile uses `scripts/phase4/container-health.mjs`) |
| Proxy Trust | `TRUSTED_PROXY_REQUIRED=1`, `TRUST_CF_CONNECTING_IP=0` | Preserve `TRUSTED_PROXY_REQUIRED=1`, `TRUSTED_PROXY_SECRET` |
| Read/Write Mode Flag | Live container runs **`MIGRATION_READ_ONLY=0`** (`compose.yaml` & `Dockerfile` default `1`) | **Start cutover at `MIGRATION_READ_ONLY=1` for read-only smoke verification, then switch to `0` on explicit approval** |
| Safety Integration Flags | `MAIL_DELIVERY_ENABLED=0`, `PROJECT_AUTOMATION_AUTO_PUBLISH=0`, `WORKSPACE_ALLOW_MIGRATION=0`, `PROJECT_ALLOW_MIGRATION=0` | Keep all disabled during cutover |

---

## 3. Integration Readiness Matrix (Tasks 4, 5, 6)

| Integration / Dependency | Verification Type | Current Live Status | Finding & Evidence | Status |
| :--- | :--- | :--- | :--- | :--- |
| **PC Status Collector (`/api/overview` / MD-16)** | Read-only host & app audit | **`503 Waiting for the PC status collector.`** | Root causes: (1) `shiv-collector.timer` and `shiv-master-push.timer` are `disabled/inactive`; (2) `/var/lib/shiv-control/snapshot.json` is `6 days` stale (`2026-12-04T10:44:20Z`); (3) `/opt/shiv-control/push_snapshot.py` targets legacy `https://www.shivpatel.in/api/control-room/snapshot` instead of `https://studio.shivpatel.in` / `127.0.0.1:13003`; (4) `serveros-sasta-tengo-app-1` has no `CONTROL_ROOM_PUSH_KEY` env var set (`feedAuth` requires `>=32` chars). *(Synthetic collector snapshot passed in Phase 5 final acceptance.)* | **FAIL / NEEDS CONFIG & APPROVAL** |
| **n8n Automation (`UWCIZeLCvuUGM9uC`)** | Live read-only MCP audit + code inspection | Partial live parity (`236` workflows, `19` active in top-200 sample) | `PORT-02` (`znWH2q245LqTt8kK`) & `TECH-03` (`KJXuFza24cX5Whdx`) actively running (`success`); `JOB-01` (`E25st6cd3sl4pa2r`) actively failing (`162495`, `162486`, `162481`). Several legacy names (`ShivPhotoPosts01`, `OAlcoDTP5kNRFgrp`, `uFAzLSFG7vb8GLXl`, `L3yhy79MTMjELUqZ`) absent from `SHIV OS` live search. App callback routes fail closed (`503` without `AUTOMATION_CALLBACK_KEY`); dispatch hard-blocked (`production_dispatch_enabled: false`). *(Synthetic smoke run & dedup passed in Phase 5C.)* | **PARTIAL** |
| **Gaming V7 (`v7-asset-host`, queues, feed)** | Read-only systemd & feed file inspection | Mixed active/disabled | `v7-asset-host.service` (`172.21.0.1:8091`), `v7-dashboard-queue.timer`, `v7-production-queue.timer`, `v7-private-staging.timer` active; `v7-production-progress.timer` disabled. `dashboard-v71/feed.json` holds `2` jobs (`6y23cQpanKA` COMPLETED Dec 5, `FjmYmD4hGfY` CANCELLED Dec 3); live MySQL has `0` `next_v7_*` rows. *(API read-only contracts passed in Phase 5/5C.)* | **PARTIAL (STALE FEED PUSH)** |
| **Local AI Runtimes (Ollama / llama.cpp / MD-12)** | Read-only host process, ports & GPU check | **Unavailable (`NO_AI_PORTS_LISTENING`)** | Zero Ollama/llama/vllm listeners on ports `11434`, `8080`, `1234`. RTX 3080 had `6,072 MiB / 10,240 MiB` VRAM used (`7%` util, `40.50 C`), leaving ~`4.17 GiB` free. `lib/md12-models.mjs` enforces literal `AI_RUNTIME_ALLOWLIST` + localhost SSRF rules, `1s..30s` timeouts, concurrency caps, and disabled paid APIs. *(Streaming tested via mock adapters in FIX-03 only.)* | **BLOCKED (LIVE) / PASS (GUARDRAILS)** |
| **MySQL 8.4 (`shiv-master-mysql`)** | Phase 5B/5C/5D restore + migration tests | Healthy (`Up 4 days`) | Clean isolated `020`–`040` ledger migration & `4s` rollback verified. | **PASS** |
| **App Security & Regression (`npm test`, `pnpm build`, routes)** | Executed live on current workspace | N/A (repo build + suite) | `514/514` unit tests pass (`0` fail); `pnpm build` clean; `60/60` admin route files call `admin()`; `40/40` mutating admin routes enforce `sameOrigin()`. *(38/40 enforce `assertWritable()`; `github-import` & `crm-notifications` POST are read/preview ops.)* | **PASS** |
