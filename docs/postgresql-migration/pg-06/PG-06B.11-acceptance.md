# PG-06B.11 Acceptance Report — Business Hub & Personal Roadmap

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Status**: PASS

## Converted Modules
- `lib/md13-business.mjs`:
  - Dual-dialect Business Hub queries (`getBusinessOverview`, `listBusinesses`, `getBusinessDetail`, `createBusiness`, `updateBusiness`, `addBusinessOffering`, `addBusinessLedgerEntry`, `addBusinessGoal`, `updateBusinessGoal`, `addBusinessLink`, `exportBusinessLedgerCsv`).
  - Uses `::jsonb` casts on `startup_plan`, boolean handling for `is_recurring`, `ILIKE` search filters, `::date` ledger range filtering, `RETURNING id` inserts, `ON CONFLICT (owner_id, business_id, target_type, target_id) DO UPDATE` link upsert, and strict multi-currency separation keeping unverified pipeline estimates distinct from collected revenue.
- `lib/md14-roadmap.mjs`:
  - Dual-dialect Personal Roadmap overview (`((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date - INTERVAL '7 days')` for 7-day habit check-ins, boolean-safe `is_completed` / `is_active` checks), filtered workspace listing, cross-linked goal CRUD (`linked_business_goal_id`, `linked_workspace_id`, `linked_task_id`, `linked_job_id`), transactional milestone progress calculation, learning items, skills, habits (`ON CONFLICT (owner_id, habit_id, completed_date) DO UPDATE`), journal entries, and idempotent due-goal notification recording (`ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id`).

## Test Evidence
- `npm test` (MySQL default): `542` tests, `530` pass, `0` fail, `12` skipped.
- `PG06B_BIZ_ROADMAP=1 node --test tests/db-postgres-business-roadmap-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass, verifying business CRUD, optimistic locking, multi-currency financial summaries, CSV ledger export, goal milestones & progress recalculation, habit upsert checkins, idempotent reminders, and `0` leftover synthetic rows.
