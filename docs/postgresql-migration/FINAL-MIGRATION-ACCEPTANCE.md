# Final PostgreSQL Migration Acceptance Report

- **Overall Status**: **GO — Production PostgreSQL Cutover & Writes Active** (First scheduled `JOB-01` cron tick pending)
- **Approved Git Commit**: `feecede1e9add5f441748ef7e233c744f2993f8f` (`migration/postgresql`, docs updated cleanly on top)
- **Production PostgreSQL Docker Image**: `sasta-tengo-postgres:feecede` (`sha256:5c9f5121db9d230527017e0e7c495c66c068d4508c55b35c29a93e8a5bfae6e3`; previous candidate `sasta-tengo-postgres:jh-pg05f` retained for rollback)
- **PostgreSQL Schema & Ledger (`postgres_shared` / `sasta_tengo.sasta`)**: `107` tables, `37` applied entries in `sasta.next_schema_migrations` (`000`–`041`, including `041-job-hunter-local.sql`)
- **Cloudflare Routing & Runtime**: `/etc/cloudflared/config.yml` (line 43) routes `studio.shivpatel.in` to `http://127.0.0.1:13004` (`sasta-tengo-postgres-candidate`, `cloudflared` `active`). Runtime flags: `DB_DIALECT=postgres`, `PGAPP_SCHEMA=sasta`, `PG_PRODUCTION_APPROVED=1`, `PG_MIGRATION_STAGING=0`, `JOB_HUNTER_LOCAL=1`, `MIGRATION_READ_ONLY=0`, `/app/media:rw`, `MAIL_DELIVERY_ENABLED=0`, `NEXT_PUBLIC_LEADS_ENABLED=0`, `PROJECT_AUTOMATION_AUTO_PUBLISH=0`.

---

## 1. Reconciliation Results (`shiv_master_local` vs `sasta_tengo.sasta`)

- **41 / 41 Original MySQL Source Tables Checked**:
  - **39 / 41 Exact Row Count & Canonical SHA-256 Checksum Matches**: `experience` (`3`), `next_booking_mutex` (`1`), `next_dashboard_preferences` (`1`), `project_automation_drafts` (`3`), `project_types` (`3`), `projects` (`3`), `studio_drafts` (`1`), `studio_photos` (`8`), `users` (`1`), plus `30` empty tables (`0` rows each).
  - **2 Expected Volatile Differences (Preserved Safely)**: `next_rate_limits` (MySQL `18` vs PG `9`), `next_sessions` (MySQL `2` vs PG `1`).
  - **Unexplained Mismatches**: `0`.
- **MySQL Origin Preserved Read-Only**: `serveros-sasta-tengo-app-1` (`127.0.0.1:13003`) remains `healthy` with `MIGRATION_READ_ONLY=1`; `shiv-collector.timer` and `shiv-master-push.timer` are `inactive`.

---

## 2. Public Connectivity, Auth, Media & Production Write Acceptance

- **Latest Public Connectivity (`curl -4` on `https://studio.shivpatel.in`)**:
  - `GET /`: `200` (`0.822s`)
  - `GET /api/v1/projects`: `200` (`0.602s`, `2101` bytes matching `13004`)
  - `GET /dashboard`: `200` (`0.582s`)
- **Authenticated Media & Access Control**:
  - `GET /api/admin/media-library`: unauthenticated `401`, authenticated `shiv_admin` session `200` (`1800` bytes).
  - `GET /api/media/projects/01509b663b3c29178a199e99b654c0ca15d35b9da0b66a1536af9759e7f01669.jpg`: `200` (`123208` bytes, `image/jpeg`).
- **Production Write Acceptance (`MIGRATION_READ_ONLY=0`, cleaned up after verification)**:
  - `POST` / `PATCH /api/admin/project-workspace` persisted `sasta.next_project_workspaces` (`planning` -> `active|v2`), then cleaned up (`0` remaining).
  - `POST` / `PATCH` / `DELETE /api/admin/tasks-v2` persisted and deleted `sasta.next_workspace_tasks` (`0` remaining).
  - Controlled `POST /api/job-hunter/ingest`, `/score` (`422` safeguard + `200` valid), `/resume-drafts`, `/agent-tasks`, and `GET /follow-ups` verified against `sasta`, then cleaned up (`0` remaining across all 5 `sasta.job_hunter_*` tables).
- **Logs**: `0` critical/fatal errors in `sasta-tengo-postgres-candidate` or `postgres_shared`.

---

## 3. Restored Job Hunter & Automation Workflows (`n8n_local`)

- **All 8 Job Hunter Workflows Active (`active=true`)**:
  - Child dependencies: `JOB-02` (`8UJvROr4lvbc5iZF`), `JOB-03` (`blFv5U8QSsU5c9EH`), `JOB-04` (`ZX25NilVkRqIyxjE`), `JOB-06` (`appUGgUNwyOJozQK`).
  - UI, router & tracker: `JOB-UI` (`GsXxkyhQbiRIxuwb`), `JOB-00` (`HvnD8Y6aX7xV9wZJ`), `JOB-05` (`Kuu8ovuZWIcLi9u5`).
  - Parent collector: `JOB-01` (`E25st6cd3sl4pa2r`).
  - All point to `https://studio.shivpatel.in/api/job-hunter/...` with shared `httpHeaderAuth` (`GIFDbIVCjes26FTf`), `review_required=true`, and `send_external_message=false`.
- **GitHub Importer (`PORT-02`, `znWH2q245LqTt8kK`)**: `active=true`; latest hourly runs `163054` (`05:30:16 UTC`) and `163023` (`04:30:16 UTC`) both **`success`**.
- **Gaming V7**: `00 | Master Reel Controller` (`wHd3TZVO26QOU5I9`) `active=true`; `HomeLab | Read-only V7 Recovery Status` (`B6mFrtggqxMQ0xIH`) and V7 sub-pipelines (`01`–`09`) remain `active=false`.

---

## 4. Remaining Limitations, Historical Data & Rollback Restrictions

- **Remaining Automation Limitations**:
  - `JOB-01` was activated at `05:44 UTC` and has not yet hit its first scheduled cron tick (`sasta.job_hunter_jobs=0`, `job_hunter_scores=0`); verify its first scheduled execution in `n8n.execution_entity`.
  - External SMTP (`MAIL_DELIVERY_ENABLED=0`), public leads/WhatsApp (`NEXT_PUBLIC_LEADS_ENABLED=0`), and automatic project publication (`PROJECT_AUTOMATION_AUTO_PUBLISH=0`) remain disabled pending separate operator approval.
  - `shiv-collector.timer` and `shiv-master-push.timer` remain `inactive`.
- **Historical Supabase Data Recovery**: **Deferred** by operator — historical Supabase Job Hunter records have not been migrated to `sasta` (`sasta.job_hunter_*` starts at `0` rows).
- **MySQL Rollback Restrictions After PostgreSQL Writes**: `serveros-sasta-tengo-app-1` (`13003`) and `shiv-master-mysql` remain running (`MIGRATION_READ_ONLY=1`). **Do not blindly roll back to MySQL once PostgreSQL business writes begin (`MIGRATION_READ_ONLY=0`)**; any subsequent rollback must account for and reconcile new PostgreSQL records.
