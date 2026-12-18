# PG-06B.12 Acceptance Report — Server Control, Automation Center & Master Overview

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Infrastructure Protection**: Production n8n workflows, Gaming V7 workers, Docker socket access, and destructive service operations (`restart`/`stop`/`deploy`) remain blocked or disabled.
- **Status**: PASS

## Converted Modules
- `lib/control-feed.mjs`: PG `ON CONFLICT (id) DO UPDATE` monotonic timestamp snapshot persistence (`payload::jsonb`).
- `lib/backend-monitoring.mjs`: PG `::jsonb` insert for `next_backend_health_history`.
- `lib/automation-executions.mjs`: PG `ON CONFLICT (integration, idempotency_key) DO NOTHING RETURNING id` dedup, `CASE WHEN $N::boolean ...` completion + `FLOOR(EXTRACT(EPOCH ...))` duration calculation, `CURRENT_TIMESTAMP(3) + ($1 * INTERVAL '1 second')` retry backoff, `COUNT(*) FILTER (WHERE ...)` health aggregation, `whereBuilder` parameterized pagination, and `parseUtcMs` timestamp parsing.
- `lib/automation-retry-dispatcher.mjs`: Atomic compare-and-set retry claim rewritten from MySQL `UPDATE ... LEFT JOIN` to PostgreSQL correlated circuit subquery `(SELECT COUNT(*) ...) < 5 RETURNING e.id`.
- `lib/workspace-workflows.mjs` & `app/api/admin/workflows/[[...path]]/route.js`: `ON CONFLICT (request_id) DO NOTHING RETURNING request_id` idempotency and parameterized owner queries.
- `lib/md16-server.mjs`: Dual-dialect server backups (`restoration_verified = false`), controlled operation audit logging (`blocked_by_policy` vs `inspect_status`), health alert recording (`ON CONFLICT DO NOTHING`), and redacted logs.
- `lib/md17-automation.mjs`: Dual-dialect automation overview (`COUNT(*) FILTER (WHERE ...)`), `whereBuilder` execution search with `ILIKE` and `(started_at AT TIME ZONE 'UTC')::date` bounds, metadata upsert (`ON CONFLICT (owner_id, workflow_id) DO UPDATE`, boolean `allow_synthetic_test`), synthetic-only manual test execution, and alert notification recording.
- `lib/master-automation-overview.mjs`, `lib/master-kpis.mjs`, `lib/master-activity.mjs`, `lib/master-search.mjs`, `lib/dashboard-stats.mjs`: Converted `is_manual IS FALSE`, `is_read IS FALSE`, `"order"`, `COUNT(*) FILTER`, `ILIKE`, `(created_at AT TIME ZONE 'UTC')::date`, and `parseUtcMs`.

## Test Evidence
- `npm test` (MySQL default): `543` tests, `530` pass, `0` fail, `13` skipped.
- `PG06B_SERVER_AUTO=1 node --test tests/db-postgres-server-automation-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass, verifying snapshot upsert, health capture, backup metadata, blocked restart policy, execution lifecycle, retry queue & CAS dispatcher, synthetic-only run policy, metadata upsert, workspace dispatch with mock transport, master KPIs/activity/search/dashboard stats, and `0` leftover synthetic rows.
