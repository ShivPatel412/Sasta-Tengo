# PG-06B.04D — Public API, Proxy Replay, Mail Outbox, and WhatsApp Lead Acceptance Report

**Branch:** `migration/postgresql`  
**Base Commit Reviewed:** `9d761d6` (rebased onto `origin/migration/postgresql`, including `lib/public-form-service.mjs` and `tests/db-postgres-public-live.test.mjs`)  
**Database Target:** `postgres_shared` (`sasta_tengo.sasta_pg05_val`, PostgreSQL `16.15`, `pgvector` `0.8.7`, role `sasta_pg_runtime`)  
**Production Schema `sasta`:** Untouched (`0` tables)  

## Summary of Changes
1. **`lib/proxy-replay.mjs`**: Converted `claimProxyNonce` to dual-dialect SQL via `queueStatement(...)` (`CURRENT_TIMESTAMP + INTERVAL '20 minutes'`) and added PostgreSQL unique-violation handling (`error.code === '23505'`) alongside MySQL (`ER_DUP_ENTRY` / `1062`).
2. **`lib/public-api.mjs`**: Reuses `submitPublicForm` from `lib/public-form-service.mjs` (which enforces `PG_MIGRATION_STAGING=1`, `PGAPP_SCHEMA=sasta_pg05_val`, and `PG_PUBLIC_FORM_TEST_ONLY=1` in PostgreSQL staging) now that `mail.mjs`, `lead-conversations.mjs`, `notification-settings.mjs`, and `proxy-replay.mjs` are converted.
3. **`tests/cdx12-dashboard-security.test.mjs`**: Updated the isolated VM harness and expiry guard check to bind `authStatement` from `lib/auth-sql.mjs` (resolving the 3 pre-existing baseline failures from `b1dc410`).
4. **`tests/db-postgres-public-queue-acceptance.test.mjs`**: Added end-to-end live `sasta_pg05_val` acceptance test suite covering Tasks D02–D08 with synthetic cleanup verification.

## Verification Evidence

### 1. Full Regression Suite (`npm test`)
- Command: `npm test`
- Result: **535 tests, 530 passed, 0 failed, 5 skipped** (`SKIP` strictly for opt-in live PostgreSQL suites without staging secrets loaded).

### 2. Live PostgreSQL Acceptance Suite (`sasta_pg05_val`)
- Command (`PG06A_LIVE=1 PG06B_LIVE=1 PG06B_LIFECYCLE=1 PG06B_PUBLIC_LIVE=1 PG_PUBLIC_FORM_TEST_ONLY=1 PG06B_PUBLIC_QUEUE=1`):
  `node --test --test-concurrency=1 tests/auth-sql.test.mjs tests/db-postgres.test.mjs tests/db-postgres-live.test.mjs tests/db-postgres-auth-lifecycle.test.mjs tests/db-postgres-auth-live.test.mjs tests/db-postgres-public-live.test.mjs tests/db-postgres-public-queue-acceptance.test.mjs`
- Result: **15/15 passed, 0 failed, 0 skipped** (`1641.20ms`).
- Scope verified:
  - **D02**: `EXPLAIN` query planning in read-only TX across all `publicReadStatement` and `publicWriteStatement` variants; `claimProxyNonce` replay rejection (`23505` -> `409`).
  - **D03**: Public READ API routes (`/api/v1/services`, `/api/v1/services/:id`, `/api/v1/projects`, `/api/v1/projects/featured`, `/api/v1/projects/category/:cat`, `/api/v1/experience`, `/api/v1/education`), inactive hiding, unsigned-bigint overflow `404`, JSON/boolean/media URL serialization.
  - **D04**: 5 concurrent identical `POST /api/v1/contacts` requests serialized via `next_booking_mutex (id=2)` producing 1 contact row, 1 mail outbox row, and 1 normalized WhatsApp conversation row; read-only (`503`) and disabled leads (`503` rollback) verified.
  - **D05**: 5 concurrent `POST /api/v1/appointments` requests serialized via `next_booking_mutex (id=1)` producing `[201, 422, 422, 422, 422]`; inactive service rejected (`422`); `POST /api/v1/project-requests` JSONB `request_data` persisted (`201`).
  - **D06**: Concurrent `deliver()` with mock SMTP claimed 4 pending outbox items with zero duplicate `messageId`s; failed SMTP held row as `review_required` (`DELIVERY_UNCERTAIN`); manual `approveNotificationRetry` (`delivery_reviewed: true`) recovered delivery (`attempts=2`, `sent`); terminal `409` on completed job; concurrent `queueSystemNotification` deduplication verified; notification preferences JSONB round-trip verified.
  - **D07**: Mocked `dispatchLeads` transitioned `200 -> accepted` and network timeout -> `uncertain`; `getConversation` & optimistic-locked `updateConversation` verified (`appointment_requested` timezone/timestamp, `409` on stale version, `human_takeover -> opted_out`, terminal guard).
  - **D08**: All synthetic records cleaned up; verified `0` rows remaining across all 13 touched `sasta_pg05_val` tables and `0` tables in `sasta`.
  - **D09**: 13/13 auth & adapter tests passed alongside PG-06B.04D suite.
