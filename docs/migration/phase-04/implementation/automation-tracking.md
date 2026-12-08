# BE-06.03 / BE-06.07 — Implemented; Pending independent verification
Prepared scripts/016-phase4-automation.sql. Apply only to the existing master schema after separate migration approval; no existing tables/records rewritten.
- Central execution history is indexed, bounded and filtered; workflow health reports last success/failure, recent failures and stale heartbeats.
- Internal services use beginExecution and recordExecution. Begin uses a workflow/operation-scoped SHA-256 idempotency key. Events require optimistic version and cannot reopen completed executions.
- Admin GET /api/admin/automation-executions; view=health. POST {action:"retry",id} requires authentication, same-origin, writable mode and rate limiting.
- A reviewed retry only queues a future intent; no scheduler/dispatcher is added. Eligible operations: discover, inspect, score; known transient failure only, maximum three retries, exponential delay capped at five minutes; five recent workflow failures open the manual retry circuit.
- POST /api/jobs/automation-events is a machine callback, NOT a public admin API. Configure separate AUTOMATION_CALLBACK_KEY privately (32+ chars). Only bounded IDs, status/version and fixed failure categories accepted; no free-form provider errors or secrets.
- Queued/running jobs older than five minutes are reported stale, not automatically replayed. Unknown outcomes require manual reconciliation. Email, publish, submit, render, preparation and arbitrary workflows are never automatically retried.
