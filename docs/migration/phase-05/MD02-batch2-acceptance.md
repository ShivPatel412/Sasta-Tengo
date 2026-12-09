# MD-02 Batch 2 acceptance

Date: 2026-12-09 (Asia/Kolkata).
Status: **PASS — isolated Batch 2 checks completed. No push or deployment executed.**

| Task | Result | Evidence |
| --- | --- | --- |
| MD-02-05 Lead management & pipeline | PASS | 21 real MySQL checks, 45 HTTP API checks, Chromium picker/detail/duplicate-warning/conversion scenarios |
| MD-02-06 Appointment management | PASS | 36 HTTP + conflict/reschedule/cancel checks, zero mail outbox entries, Chromium list & calendar views |
| MD-02-07 Sales Kanban board | PASS | 8-column board, keyboard & select stage moves, exact currency grouping, optimistic conflict recovery, mobile scroll |
| MD-02-08 Internal notes & activity | PASS | 39 HTTP checks, private notes across contacts/leads/appointments, immutable system events, public API isolation |

## Database migrations (additive, tested in isolated MySQL 8.4 only)

- `scripts/023-crm-sales-leads.sql`: `next_crm_leads`, `next_crm_lead_sources`, `next_crm_activity`.
- `scripts/024-crm-appointments.sql`: additive nullable columns on `appointments` (`contact_id`, `lead_id`, `meeting_type`, `meeting_location`, `meeting_url`, `duration_minutes`, `version`) and `next_crm_appointment_events`.
- `scripts/025-crm-notes.sql`: `next_crm_notes` for private editable notes separated from immutable system event tables.

## API contracts

- `/api/admin/sales-leads` (`GET`, `POST`), `/api/admin/sales-leads/stats`, `/api/admin/sales-leads/board`, `/api/admin/sales-leads/contacts`, `/api/admin/sales-leads/submissions`, `/api/admin/sales-leads/convert` (`POST`), `/api/admin/sales-leads/:id` (`GET`, `PUT`), `/api/admin/sales-leads/:id/stage` (`PATCH`), `/api/admin/sales-leads/:id/sources`, `/api/admin/sales-leads/:id/activity`.
- `/api/admin/crm-appointments` (`GET`, `POST`), `/api/admin/crm-appointments/overview`, `/api/admin/crm-appointments/:id` (`GET`, `PUT`), `/api/admin/crm-appointments/:id/reschedule` (`PATCH`), `/api/admin/crm-appointments/:id/cancel` (`PATCH`).
- `/api/admin/crm-notes` (`POST`), `/api/admin/crm-notes/:id` (`PUT`), `/api/admin/crm-notes/timeline` (`GET`).
- All endpoints enforce `admin()` session validation, `sameOrigin(request)` and `assertWritable()` on mutations, per-category `rateLimit`, and `Cache-Control: private, no-store`.

## Executed checks

- **434** Node regression tests passed (0 failed, 0 skipped).
- **21/21** isolated MySQL 8.4 sales-lead DB checks (`tests/phase5-md02-sales-db.acceptance.mjs`): creation, readback, duplicate warning, partial update preservation, concurrent optimistic update race, conversion, concurrent conversion race, rollback, activity history.
- **45** MD-02-05 HTTP checks + **36** MD-02-06 HTTP checks + **39** MD-02-08 HTTP checks passed across writable and read-only (`MIGRATION_READ_ONLY=1`) isolated containers.
- Chromium desktop (1440px) and mobile (390px) light/dark theme scenarios passed with zero page errors and zero horizontal document overflow.
- All temporary Docker networks, MySQL 8.4 containers, and candidate images were removed on exit. Production containers, databases, n8n workflows, and backups remained untouched.
