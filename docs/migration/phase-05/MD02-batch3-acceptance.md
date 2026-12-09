# MD-02 Batch 3 acceptance

Date: 2026-12-09 (Asia/Kolkata).
Status: **PASS — isolated Batch 3 checks completed. No push or deployment executed.**

| Task | Result | Evidence |
| --- | --- | --- |
| MD-02-09 Follow-up reminders | PASS | Persisted due dates, completion/dismissal, overdue detection, summary integration in CRM Overview |
| MD-02-10 Advanced CRM search | PASS | Cross-entity search, stage/priority/date filters, allowlisted sort fields across leads, contacts, appointments, submissions |
| MD-02-11 Notifications & email | PASS | Safe-mode outbox inspection and dry-run synthetic template previews (`MAIL_DELIVERY_ENABLED=0`) |
| MD-02-12 WhatsApp CRM controls | PASS | Consent and inbound lead views with human takeover and irreversible opt-out; outbound messaging disabled |

## Database migration (additive, isolated MySQL 8.4)

- `scripts/026-crm-automation.sql`: `next_crm_reminders` (`owner_id`, `entity_type`, `entity_id`, `title`, `notes`, `priority`, `due_at`, `status`, `completed_at`, `version`).

## API contracts

- `/api/admin/crm-reminders` (`GET`, `POST`), `/api/admin/crm-reminders/summary` (`GET`), `/api/admin/crm-reminders/:id` (`PATCH`).
- `/api/admin/crm-search` (`GET`).
- `/api/admin/crm-notifications` (`GET`, `POST` synthetic dry-run preview only).
- `/api/admin/crm-whatsapp` (`GET`, `PATCH` for human takeover / opt-out controls).

## Executed checks

- **441** Node regression tests passed (0 failed, 0 skipped).
- **37** isolated HTTP checks passed across writable and read-only (`MIGRATION_READ_ONLY=1`) containers.
- Chromium desktop (1440px) and mobile (390px) dark-mode checks passed with zero page errors and zero horizontal overflow.
- Real SMTP delivery and external n8n WhatsApp automation remained disabled throughout.
