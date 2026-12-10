# PG-06B.08 Acceptance Report — Job Hunter & Master Settings

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Status**: PASS

## Converted Modules
- `lib/md08-jobs.mjs`:
  - Parameterized Job Hunter workspace filtering (`whereBuilder` with `ILIKE` on `company`, `role_title`, `COALESCE(location, '')`), `next_job_resumes`, `next_job_tracker_jobs`, `next_job_drafts`, `next_job_interviews` queries and `RETURNING id` inserts.
  - Optimistic concurrency checks (`FOR UPDATE` + `affectedCount` on `RETURNING id`), UTC date fallback `(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date` on stage move to `applied`.
  - Boolean `is_default` resume switching (`UPDATE ... SET is_default = false`).
  - Idempotent follow-up notice recording via `INSERT INTO next_system_notifications ... ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id`.
  - Explicit `::jsonb` casts on JSONB columns (`required_skills`, `company_contacts`, `company_links`, `skills`).
- `lib/md09-settings.mjs`:
  - Dual-dialect `getMasterSettings`, `saveMasterSettings` (boolean `reduced_motion`, `::jsonb` casts on `hidden_modules`, `widget_layout`, `notification_categories`, `RETURNING owner_id` optimistic check), and `exportSelectedWorkspaceData` across `settings`, `tasks`, `projects`, `experiences`, `jobs`.
- `lib/dashboard-preferences.mjs`:
  - Dual-dialect `loadAppearance` and `saveAppearance` (`ON CONFLICT (user_id) DO UPDATE`, PG `42703` undefined-column fallback alongside MySQL `ER_BAD_FIELD_ERROR`).

## Test Evidence
- `npm test` (MySQL default): `539` tests, `530` pass, `0` fail, `9` skipped (PG-gated live acceptance tests skipped cleanly without opt-in flags).
- `PG06B_JOBS_SETTINGS=1 node --test tests/db-postgres-jobs-settings-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass (`136.7ms`), verifying resume default switching, job CRUD + stage move auto-`applied_at`, optimistic `409` conflicts, drafts/interviews, follow-up notification idempotency, deterministic skills matching (`ai_score: null`), settings upsert + conflict + export + session revocation, dashboard appearance partial upsert, and `0` leftover synthetic rows.
