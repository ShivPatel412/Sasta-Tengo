# Phase 4 • Studio backend acceptance

## ST-12 • APIs

[Route inventory and acceptance matrix](api-matrix.md) compares the latest successful Vercel source found in Phase 1 with the Studio candidate. All 40 historical Next.js route files are present, with no changed exported methods. Studio adds the local media GET route. Five historical route implementations differ: the public and admin catch-alls, upload, project jobs, and Funny Reels. Availability and response behavior of Vercel-managed rewrites and original deployment-only settings remain unverified.

The public catch-all supports collection/item reads for services, projects, experience and education, plus featured and category project filters. POST accepts contacts, appointments and project requests. The admin catch-all contains login, logout, session, appearance, category/stats reads and the project, project type, contact, appointment and experience resource families. Admin lists use authenticated pagination, search and resource-specific filters. Body contracts and SQL evidence are recorded in the tests. Public resource and authenticated form and project reads returned no-store where asserted. Media tests validated exact stored bytes and content types. The test suite also covers concurrent deduplication, rollback, sanitization, rate limiting, origin protection and the read-only write gate.

The recorded route inventory is broader than executed HTTP coverage. Job Hunter, Control Room, photo publishing, Gaming Studio/private Reels, lead dispatch/callbacks, external workflows and the remaining inventory-only rows are not accepted end to end.

## ST-13 • GitHub automation

The Worker-backed apex returned 404 for the project job API. Studio is the admin and automation origin. The checked-in n8n workflow, worker sample configuration, exact-origin validation and deployment notes now use Studio. The active production n8n workflow and credentials were untouched.

A public read of the authorized source repository verified GitHub metadata and README extraction. The focused tests cover discovery, revision hashing, cover retries/reuse and normal/failing provider responses with synthetic data. Detached Chromium captured synthetic cover and screenshot files. The isolated app validated repeated upload reuse, exact retrieval, draft and gallery storage, owner approval, stale revision failure, and update of the same project after a changed revision. An isolated n8n CLI workflow authenticated and read the latest published revision from that isolated database. The production workflow export was tested at its code-node level. It was not run end to end with the real provider keys, and the synthetic cover did not invoke the external image model.

No project was published publicly. Provider deployment/webhook synchronization, active n8n scheduling, production GitHub scanning and provider-generated media remain unverified. Studio still lacks the deployed project-automation key, and full verification requires a scoped staging credential set and authorization for an integration run.

## ST-14 • Forms and communication

Isolated HTTP calls verified contacts, appointment creation and conflicts, project requests, RSVP replay and conflicting payload rejection, and dashboard forms retrieval with permission, search, filter, page and no-store assertions. The mail outbox contained exactly four pending jobs for the four accepted fixture submissions. The authenticated notification cron endpoint respected disabled delivery without consuming retry budget.

A local certificate-verified TLS SMTP sink accepted only synthetic recipients under example.invalid. It returned a temporary 451 for one recipient; the retry preserved the administrator delivery checkpoint and processed the remaining recipient once. WhatsApp worker HTTP tests verified bearer authorization, invalid input rejection, duplicate message claims, repeat updates, persisted lead rows, and opt-out and admin list readback. Real SMTP, WhatsApp delivery, provider callbacks and external n8n leads workflows were not exercised.

## Results and release gate

| Evidence | Result |
|---|---|
| [Security and transactions](st-05g-security.txt), [bookings](st-05d-appointments.txt), [projects](st-05e-projects.txt), [media](st-05f-media.txt) | 82 passed, 0 failed |
| [HTTP, Chromium, SMTP and n8n](integrated-results.txt) | 10 passed, 0 failed |
| [Focused Node](focused-unit.txt), [Python worker](worker-unit.txt) | 70 passed, 0 failed |
| [Public GitHub readback](github-readback.txt) | 1 passed |

Full backend acceptance remains open on the external credentials and missing source data recorded in Phases 1 and 2. No production settings or records changed. The site remained read-only, delivery and auto-publish stayed disabled, and Vercel was left connected. Only the checked-in automation configuration, guards, tests and reports changed.
