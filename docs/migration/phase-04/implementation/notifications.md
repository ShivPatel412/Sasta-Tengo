# BE-07 — Implemented; Pending independent verification
Prepared additive MySQL migration 017 (dedup claims, delivery state, preferences, system notices). Existing outbox rows remain intact. Existing claims are seeded from outbox records; do not execute until migration approval.
- MAIL_DELIVERY_ENABLED must equal 1 to open SMTP; proposed configuration remains 0. SMTP configuration uses certificate verification/TLS 1.2+, STARTTLS required except implicit TLS, bounded connection/socket timeouts, sender and recipient validation.
- CONTACT/request/appointment, RSVP and fixed-code system templates are reusable inert plain text. Admin/client preferences stored centrally; no credential values exposed.
- Transactional enqueue claim prevents repeat kind/record entries. Old duplicated outbox rows are not deleted by migration; operator must reconcile any such historical queue before enabling delivery.
- Sending uses durable claim and independent administrator checkpoint. Failed/ambiguous SMTP or checkpoint outcome is held for manual review, not automatically retried. A stable Message-ID is not proof of exactly-once external delivery.
- Admin GET /api/admin/notifications (?view=preferences), POST actions preferences/retry/preview. Retry requires delivery_reviewed:true, maximum three total attempts and one-minute delay. Stuck sending requires provider review/operator reconciliation, not blind retry.
- preview is a fixed synthetic test-email rendering; always sent:false. No send-test endpoint or real SMTP action executed.
- queueSystemNotification accepts only fixed event codes and correlation UUID, persists atomically; does not send. No background scheduler activated.
- Existing notification cron endpoint is reused; no additional cron job created.
