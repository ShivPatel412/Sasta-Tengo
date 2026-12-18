# PG-06B.05 — CRM & Appointments Dual-Dialect Conversion Acceptance Report

**Branch:** `migration/postgresql`  
**Previous Checkpoint:** `33a8f5e`  
**Database Target:** `postgres_shared` (`sasta_tengo.sasta_pg05_val`, PostgreSQL `16.15`, role `sasta_pg_runtime`)  
**Production Schema `sasta`:** Untouched (`0` tables)  

## Converted Files
1. `lib/dialect-sql.mjs` — Shared dual-dialect helper primitives (`isPg`, `dialectSql`, `insertedId`, `affectedCount`, `isDuplicateError`, `parseUtcMs` handling `+00` PostgreSQL timestamptz offsets, and parameterized `whereBuilder` with `STRPOS(LOWER(...))` search and UTC date ranges).
2. `lib/crm-analytics.mjs` — Multi-query KPIs, pipeline stats, weighted conversion counts, and submission trends.
3. `lib/crm-appointments.mjs` — Appointment CRUD, conflict/overlap detection using `make_interval(mins => ...)`, reschedule/cancel workflows, optimistic locking, and JSONB event logging.
4. `lib/crm-contacts.mjs` — Contact upsert with `next_booking_mutex (id=2)` lock (`ON CONFLICT DO UPDATE`), `REGEXP_REPLACE(..., 'g')` phone normalization, and cross-activity aggregation.
5. `lib/crm-csv.mjs` — CSV export/import for leads and contacts with duplicate detection, formula sanitization preservation, and transactional `RETURNING id`.
6. `lib/crm-notes.mjs` — Polymorphic CRM notes (`RETURNING id`, optimistic version checks) and unified activity timeline (`jsonb ->> 'contact_id'` matching).
7. `lib/crm-notifications.mjs` — Replaced MySQL `IF(...)` with ANSI `CASE WHEN ... THEN ... ELSE ... END`.
8. `lib/crm-reminders.mjs` — Reminder summary, filtering (`overdue`, `due_today` UTC date comparison), `STRPOS` search, creation (`RETURNING id`), and UTC ISO offset parsing via `parseUtcMs`.
9. `lib/crm-sales-leads.mjs` — Pipeline CRUD, Kanban pagination, submission-to-lead conversion (`23505` duplicate rejection), contact/submission search, and stage transitions.
10. `lib/crm-search.mjs` — Unified CRM search across typed `UNION ALL` branches with PostgreSQL sort casts.
11. `lib/crm-whatsapp.mjs` — Inbound WhatsApp leads & `next_lead_conversations` overview/controls.
12. `lib/workspace-crm.mjs` — Unified inbox `listLeads` (`ILIKE` search + UTC range), `moveLead` (`RETURNING id`), and `crmOverview` KPIs.

## Test Verification
- **`npm test` (MySQL default regressions):** `536` tests, **`530` passed, `0` failed**, `6` opt-in live PG tests skipped.
- **CRM Live PostgreSQL Acceptance (`tests/db-postgres-crm-acceptance.test.mjs`, `PG06B_CRM=1`):** **`1/1` passed, `0` failed** against `sasta_pg05_val`, exercising all 11 CRM modules + verifying `0` remaining synthetic rows across all touched tables.
