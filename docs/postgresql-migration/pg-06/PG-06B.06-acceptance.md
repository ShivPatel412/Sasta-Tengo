# PG-06B.06 — Tasks, Projects, Automation & Admin CRUD Dual-Dialect Conversion Acceptance Report

**Branch:** `migration/postgresql`  
**Previous Checkpoint:** `aa48398`  
**Database Target:** `postgres_shared` (`sasta_tengo.sasta_pg05_val`, PostgreSQL `16.15`, role `sasta_pg_runtime`)  
**Production Schema `sasta`:** Untouched (`0` tables)  

## Converted Files
1. `lib/workspace-tasks.mjs` — Legacy task list (`ILIKE`), create (`RETURNING id`), and optimistic-locked update.
2. `lib/md03-tasks.mjs` — Overview, `listTasksV2` (`CASE` priority ordering, `is_completed`/`is_running` boolean predicates), detail, subtasks, dependency cycle checks, single-active-timer lock (`23505`), elapsed time (`EXTRACT(EPOCH)`), manual time (`make_interval`), recurrence occurrence dedup (`ON CONFLICT (recurrence_key) DO NOTHING RETURNING id` avoiding PG `25P02`), analytics, reminders, saved filters.
3. `lib/md04-projects.mjs` — Private workspaces, phases, milestones, task links, and portfolio separation with explicit PostgreSQL parameter casts (`$3::bigint IS NOT NULL`).
4. `lib/project-automation.mjs` — GitHub draft ingestion (`ON CONFLICT DO NOTHING`), `users` lookup, review/publish preservation (`parseUtcMs` comparison + double-quoted `"order"` column updates).
5. `app/api/admin/tasks/[[...path]]/route.js` — Single-task GET `$1, $2` dialect selection.
6. `app/api/jobs/projects/route.js` — `(provenance::jsonb ->> 'cover_status')` extraction.
7. `app/api/admin/[...path]/route.js` — Double-quoted dynamic table/column updates (`"order"`, `"projects"`), `ILIKE` search, `is_read` boolean filters, `Number(count)`, `23505` duplicate type handling.

## Verification
- **`npm test`**: `537` tests, **`530` passed, `0` failed**, `7` opt-in live PG tests skipped.
- **`tests/db-postgres-tasks-projects-acceptance.test.mjs` (`PG06B_TASKS_PROJECTS=1`)**: **`1/1` passed, `0` failed** in `222ms` against `sasta_pg05_val`, with `0` remaining synthetic rows across all 14 touched tables.
