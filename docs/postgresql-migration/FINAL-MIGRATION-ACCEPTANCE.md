# Final PostgreSQL Migration Acceptance Report

- **Overall Status**: **NO-GO for Public Cutover** (Backend, Schema, Candidate Image & Reconciliation **PASS**; Public Cutover & Write Enablement **DEFERRED** at Task 12 Connectivity Gate)
- **Approved Git Commit**: `feecede1e9add5f441748ef7e233c744f2993f8f` (`migration/postgresql`)
- **PostgreSQL Candidate Docker Image**: `sasta-tengo-postgres:feecede` (`sha256:5c9f5121db9d230527017e0e7c495c66c068d4508c55b35c29a93e8a5bfae6e3`; rollback image `sasta-tengo-postgres:jh-pg05f` retained)
- **PostgreSQL Schema & Ledger (`postgres_shared` / `sasta_tengo.sasta`)**: `107` tables, `37` applied entries in `sasta.next_schema_migrations` (`000`–`041`, including `041-job-hunter-local.sql`)
- **Routing Destination**: `/etc/cloudflared/config.yml` (line 43) remains on `http://127.0.0.1:13003` (`serveros-sasta-tengo-app-1`, MySQL, `MIGRATION_READ_ONLY=1`). PostgreSQL candidate `sasta-tengo-postgres-candidate` is healthy on `127.0.0.1:13004` (`DB_DIALECT=postgres`, `PGAPP_SCHEMA=sasta`, `PG_PRODUCTION_APPROVED=1`, `PG_MIGRATION_STAGING=0`, `JOB_HUNTER_LOCAL=1`, `MIGRATION_READ_ONLY=1`, `/app/media:ro`).

---

## 1. Reconciliation Results (`shiv_master_local` vs `sasta_tengo.sasta`)

- **41 / 41 Original MySQL Source Tables Checked**:
  - **39 / 41 Exact Row Count & Canonical SHA-256 Checksum Matches**: `experience` (`3`), `next_booking_mutex` (`1`), `next_dashboard_preferences` (`1`), `project_automation_drafts` (`3`), `project_types` (`3`), `projects` (`3`), `studio_drafts` (`1`), `studio_photos` (`8`), `users` (`1`), plus `30` empty tables (`0` rows each).
  - **2 Expected Volatile Differences (Preserved Safely)**: `next_rate_limits` (MySQL `18` vs PG `9`), `next_sessions` (MySQL `2` vs PG `1`).
  - **Unexplained Mismatches**: `0`.
- **Source-Writer Freeze**: Verified (`MIGRATION_READ_ONLY=1`, `MAIL_DELIVERY_ENABLED=0`, `PROJECT_AUTOMATION_AUTO_PUBLISH=0`, `shiv-collector.timer` & `shiv-master-push.timer` `inactive`).

---

## 2. n8n Workflow States (`n8n_local`)

- **Job Hunter (`JOB-00`–`JOB-06`, `JOB-UI`)**: All `8` workflows point to `https://studio.shivpatel.in/api/job-hunter/...`, share `httpHeaderAuth` credential `GIFDbIVCjes26FTf`, have `0` pending executions, and remain paused (`active=false`, `isArchived=false`).
- **Other Integrations**: `SHIV OS | PORT-02 - GitHub Dashboard Sync` (`znWH2q245LqTt8kK`) is `active=true`; `HomeLab | Read-only V7 Recovery Status` (`B6mFrtggqxMQ0xIH`) is `active=false`.

---

## 3. Completed Acceptance Checks

- **PG-06B.15**: Repo-wide SQL/driver audit, `pnpm install --frozen-lockfile`, `npm run build` (23/23 static pages), `25/25` live PG acceptance tests, `561` total (`546` pass, `15` opt-in PG skipped).
- **JH-PG-07F & API Safeguards (`9c88622`)**: `JOB-02` simulated scoring (`6/6` jobs, `2` high-match) and backend `scoreSchema` safeguards (`4/4` workflow tests, `562` total / `547` pass).
- **JH-PG-08A & `JOB-03`/`04`/`UI`**: Rollback-only draft validation (`1/1` pass, `563` total / `547` pass) and `3/3` n8n draft endpoint runs on `sasta_pg05_val`.
- **JH-PG-09 & JH-PG-10**: `JOB-05` follow-up/reminder deduplication, non-nested transactions, completion handling, dashboard listing/search/filtering/stats/recovery/task queue on `sasta_pg05_val` (`0` leftover rows).
- **Production Migration `041` & Candidate `13004` Smoke**: `sasta` upgraded `102 -> 107` tables (`36 -> 37` ledger rows), `sasta_pg_runtime` verified (`SELECT`/`EXECUTE` ok, DDL blocked `42501`), `127.0.0.1:13004` returned `200` on `/`, `/api/v1/projects`, `/dashboard`, `401` unauth, and `503` on writes (`MIGRATION_READ_ONLY=1`). No `SUPABASE_*` runtime dependency on candidate.

---

## 4. Remaining Limitations, Historical Data & Rollback Restrictions

- **Public Tunnel Connectivity Blocker**: `https://studio.shivpatel.in` experienced intermittent >10s timeouts during bounded connectivity checks (`Task 12` **NO-GO**), halting routing cutover (`13003 -> 13004`), `MIGRATION_READ_ONLY=0`, and `JOB-*` activation.
- **Historical Supabase Job Hunter Data**: **Unresolved** — historical Supabase Job Hunter records have not been migrated to `sasta` (`sasta.job_hunter_*` tables currently hold `0` rows) and must not be treated as recovered.
- **Rollback Restrictions After PostgreSQL Writes**: `serveros-sasta-tengo-app-1` (`13003`) and `shiv-master-mysql` remain live as the pre-write rollback path. **Once PostgreSQL business writes begin (`MIGRATION_READ_ONLY=0`), do not blindly roll back to MySQL**; any subsequent rollback must account for and reconcile new PostgreSQL records.
