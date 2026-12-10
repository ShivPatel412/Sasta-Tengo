# BE-06.03 / BE-06.07 — Implemented; Pending independent verification
Prepared scripts/016-phase4-automation.sql. Apply only to the existing master schema after separate migration approval; no existing tables/records rewritten.
- Central execution history is indexed, bounded and filtered; workflow health reports last success/failure, recent failures and stale heartbeats.
- Internal services use beginExecution and recordExecution. Begin uses a workflow/operation-scoped SHA-256 idempotency key. Events require optimistic version and cannot reopen completed executions.
- Admin GET /api/admin/automation-executions; view=health. POST {action:"retry",id} requires authentication, same-origin, writable mode and rate limiting.
- A reviewed retry only queues a future intent; no scheduler/dispatcher is added. Eligible operations: discover, inspect, score; known transient failure only, maximum three retries, exponential delay capped at five minutes; five recent workflow failures open the manual retry circuit.
- POST /api/jobs/automation-events is a machine callback, NOT a public admin API. Configure separate AUTOMATION_CALLBACK_KEY privately (32+ chars). Only bounded IDs, status/version and fixed failure categories accepted; no free-form provider errors or secrets.
- Queued/running jobs older than five minutes are reported stale, not automatically replayed. Unknown outcomes require manual reconciliation. Email, publish, submit, render, preparation and arbitrary workflows are never automatically retried.

# BE-06.07 — Implemented; Pending independent verification
Existing workspace webhook dispatch now optionally records tracking under AUTOMATION_TRACKING_ENABLED=1. Existing durable next_workflow_runs claims remain authoritative. Accepted means running/awaiting callback, never succeeded. Unconfirmed dispatch records uncertain, never automatically retries. Receiving workflow must preserve returned tracking_id/version and echo the version on callbacks; subsequent events use incremented versions.
Retry delay is enforced by the event update's available_at predicate. Manual retry is an intent only; a separately reviewed dispatcher must respect available_at and idempotency. No dispatcher, active workflow or scheduler modified.
Job preparation response bodies are bounded to 16 KB. Existing service failure responses remain generic. Test fixtures were updated for additive outbox claim tables; no test/migration was executed.
