# PG-06B.13 Acceptance Report — Messaging, Notifications & RSVP

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **External Delivery Safety**: Real mail, WhatsApp API dispatch, and n8n webhook firing remained disabled (`MAIL_DELIVERY_ENABLED` unset; only isolated database persistence verified).
- **Status**: PASS

## Converted Modules
- `lib/shiv-whatsapp-leads.mjs`: Dual-dialect WhatsApp message deduplication claim (`ON CONFLICT (message_id) DO NOTHING RETURNING message_id`), idempotent lead upsert (`ON CONFLICT (sender) DO NOTHING`, `FOR UPDATE`, monotonic status transition preserving `human_takeover` & `opted_out`, boolean `handoff_requested`), `whereBuilder` parameterized `ILIKE` search, and `updateWhatsappLead` with `affectedCount`.
- `app/api/jobs/whatsapp-leads/route.js`: Parameterized single-sender status check (`$1`) and `CURRENT_TIMESTAMP` follow-up cutoff.
- `lib/master-notifications.mjs`: Parameterized multi-source feed (`is_manual IS FALSE`, `CASE WHEN o.sent_at IS NOT NULL ...`, `$1` gaming lookup, `parseUtcMs` `+00` offset parsing, parameterized `event_key IN ($2,...)`), and idempotent read markers (`ON CONFLICT (owner_id, event_key) DO NOTHING`).
- `lib/rsvp.mjs`: Idempotent RSVP persistence (`INSERT INTO next_rsvps ... ON CONFLICT (request_id) DO NOTHING RETURNING id`, `payload::jsonb`, `FOR UPDATE` canonical payload mismatch `409`, transactional outbox enqueue).

## Test Evidence
- `npm test` (MySQL default): `544` tests, `530` pass, `0` fail, `14` skipped.
- `PG06B_MSG_NOTIF=1 node --test tests/db-postgres-messaging-notifications-acceptance.test.mjs` against `sasta_pg05_val`: `1/1` pass, verifying claim dedup, lead state machine, job GET route, 8-source notifications + mark-read idempotency, RSVP submit/replay/conflict + outbox enqueue, and `0` leftover synthetic rows.
