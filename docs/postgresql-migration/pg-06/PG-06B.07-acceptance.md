# PG-06B.07 — Experience & Gaming Studio Dual-Dialect Conversion Acceptance Report

**Branch:** `migration/postgresql`  
**Previous Checkpoint:** `1ac2eb4`  
**Database Target:** `postgres_shared` (`sasta_tengo.sasta_pg05_val`, PostgreSQL `16.15`, role `sasta_pg_runtime`)  
**Production Schema `sasta`:** Untouched (`0` tables)  

## Converted Files
1. `lib/md05-experience.mjs` — Experience workspace list (`ILIKE`, `"order"`), overview, extended create/update (`next_experience_profiles` JSONB columns), and CSV/JSON export.
2. `lib/md06-gaming.mjs` — Staged sources (`ON CONFLICT (owner_id, video_id) DO NOTHING RETURNING id`, boolean `rights_confirmed`), reel review state transitions (`publication_blocked = true`), dashboard builder.
3. `lib/gaming-intake.mjs` — V7.1 intake submission (`ON CONFLICT DO NOTHING`), mock webhook receipt tracking, and submission listing.
4. `lib/v7-intake.mjs` — YouTube intake deduplication (`ON CONFLICT DO NOTHING RETURNING request_id`).
5. `lib/reel-dispatch.mjs` — Workflow run dispatch tracking (`next_workflow_runs`, `ON CONFLICT (request_id) DO NOTHING RETURNING request_id`).
6. `lib/v7-framing.mjs` — Binary asset `BYTEA` storage (`next_v7_framing_assets`), reconciliation head upserts, candidate dossiers (`ON CONFLICT DO UPDATE`), keyset cursor pagination, and `RETURNING sequence` event logging.
7. `app/api/admin/gaming-studio-v2/[[...path]]/route.js` — `$1` parameterized queries for sources and reel reviews.
8. `app/api/admin/gaming-v7-dashboard/route.js` — Added dialect helper import (`isPg`) alongside ANSI queries.

## Verification
- **`npm test`**: `538` tests, **`530` passed, `0` failed**, `8` opt-in live PG tests skipped.
- **`tests/db-postgres-experience-gaming-acceptance.test.mjs` (`PG06B_EXP_GAMING=1`)**: **`1/1` passed, `0` failed** in `166.54ms` against `sasta_pg05_val`, with `0` remaining synthetic rows across all 12 touched tables. Gaming V7 workers and real webhooks remained untouched/mocked.
