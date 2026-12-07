# Phase 10 • NO-GO for production cutover or Vercel removal

## ST-30 • Acceptance score

Eight of 20 explicit readiness criteria passed within the stated scope (40%, unweighted). Six are partial, five are blocked and one failed. A partial result earns no credit. The staging passes establish reproducible behavior and do not authorize production writes.

| Criterion | Result | Evidence |
|---|---|---|
| Live website and Studio login availability | PASS | Fresh apex and Studio HTTP 200. Same healthy container, zero restarts. |
| Historical source visual parity and three viewport sizes in staging | PASS | Phase 3 screenshot pairs and final Playwright rerun. |
| Staged admin authentication and access guards | PASS | Login/logout, reload, expiration, owner-only access, host-only cookies, CSRF and rate limiting. |
| Staged core CRUD, forms, appointments and outbox | PASS | Phase 4 HTTP, database assertions and local TLS SMTP retry. |
| Staged GitHub project approval and revision synchronization | PASS | Phase 4 draft, browser assets, paused public publishing, isolated n8n readback. |
| Local DB and mounted media backup restoration | PASS | Repeated restore from approved E: snapshot in Phase 8. |
| Gated traffic rollback rehearsal | PASS | Phase 9 rejected a faulty candidate, switched to a healthy build and restored the previous route. |
| Candidate runtime without Blob SDK | PASS | Phase 5 container package check and Phase 10 live package check. |
| Exact original deployed visual baseline and every module | PARTIAL | Reconstructed source baseline matches sampled screens. Original authenticated Vercel comparison and some modules unavailable. |
| Complete API contract parity | PARTIAL | All 40 historical route files mapped. Provider routes and several contracts remain inventory-only. |
| Routing and trusted private access | PARTIAL | Observed ingress and isolated Traefik proof. Live Studio bypasses Traefik. Authoritative policy and managed settings pending. |
| Live integration and callback coverage | PARTIAL | Isolated n8n and Gaming fixtures passed. No live provider/worker lifecycle verified. |
| Performance and continuous monitoring | PARTIAL | Low-concurrency measurements and running services verified. Continuous alerts and deployed monitoring not established. |
| Production security sign-off | PARTIAL | Scoped staged checks pass. Dependency advisory audit, edge policy and restrictive CSP validation remain open. |
| Complete original database reconciliation | BLOCKED | Authoritative source export missing. Apex six projects, Studio three. |
| Historical media, originals and galleries | BLOCKED | Original object inventory and bytes unavailable. Eight Studio photo rows have no corresponding files in the mounted photos directory. |
| Studio and external communications live parity | BLOCKED | Historical Photo Studio data/path, Drive config, SMTP, WhatsApp and Supabase acceptance unavailable. |
| Cron ownership and duplicate-free cutover | BLOCKED | No authoritative Vercel schedule export. No scheduler activated during this audit. |
| GitHub-to-ServerOS gated production pipeline | BLOCKED | No scoped deploy-on-push configuration/history or authorized test push. |
| Original Vercel operational rollback | FAIL | Provider endpoint returns HTTP 402. Original resources remain connected. |

## ST-31 • Independence

Studio runs on Shiv through Cloudflare Tunnel and connects to MySQL. The socket snapshot only observed established remote port 3306. This is a point observation and cannot rule out transient network traffic. The app does not require the Blob SDK to start or serve the checked endpoints. Explicit Vercel storage CSP allowances remain. Historical private media and cron ownership remain unresolved. The retained Vercel configuration is for historical deployment and excludes the current deployment branch. The automation hook and provider-managed middleware and settings were unavailable from Vercel. The Git source documents the Next.js security headers and catch-all behavior. No current reliance on Vercel Functions was observed in tested endpoints.

## ST-32 • Reconciliation, artifacts and readiness

| Dataset | Phase 2 backup / baseline | Phase 10 live | Isolated rehearsal |
|---|---:|---:|---|
| Base tables | 35 | 35 | 35 restored |
| Projects | 3 | 3 | 6 with explicit public-data-only mapping |
| Services | 0 | 0 | Synthetic booking verified in prior tests |
| Contacts / appointments / outbox | 0 / 0 / 0 | 0 / 0 / 0 | Synthetic CRUD and outbox exercised |
| Studio photos | 8 | 8 | No historical photo-object restore |

Apex retains six projects. Phase 2 preserves local IDs 1–3 and rehearses source IDs 4–6 in staging. The proposed source ID 7 → Studio ID 1 mapping requires original-source and metadata review. No live reconciliation was performed.

- [Original vs current features](../phase-01/feature-parity.md), [database plan](../phase-02/reconciliation.md), [Playwright comparisons](../phase-03/README.md), [final browser rerun](browser-rerun.txt)
- [API matrix and integrations](../phase-04/README.md), [Vercel dependency and scheduling inventory](../phase-05/README.md), [source matches](vercel-source.txt)
- [Routing and origins](../phase-06/README.md), [integration tests](../phase-07/README.md), [performance, security, monitoring and restore](../phase-08/README.md)
- [Deploy and rollback evidence](../phase-09/README.md), [live checks](live.txt), [Git checkpoints and changed-file evidence](evidence.txt)

ST-15 through ST-17 are partial. ST-18 and ST-19 are partial, ST-20 is blocked on reconciliation. ST-21 through ST-27 are partial. ST-28 is blocked and ST-29 passed in staging only. ST-30 and ST-31 are partial. ST-32 is complete as a readiness report with a NO-GO result. The production Vercel rollback criterion failed.

## Cutover and emergency rollback

1. Recover scoped original DB, media, cron and deployment evidence. Confirm exact primary source, original object permissions and complete recorded media checksums.
2. Rehearse full reconciliation, provider integrations and a revision-pinned deployment under a separate staging identity. Verify actual production alerts, trusted routes and backup key escrow, and restore the paired source and destination backups.
3. Request explicit approval for a scheduled cutover. Capture route, image digest, configuration and fresh data snapshots. Freeze or partition writers, preserve the current app, and keep migration read-only while verifying the new route and data with the required parity suite.
4. On failure restore the previous Studio route to loopback 13003 and verify prior container digest, home/login and project response fingerprint. Stop new writes and keep them disabled. Recover DB/media to a fresh target, preserving writes accepted since the snapshot, before any data switch.
5. Consider Vercel removal only after an independently approved soak and rollback gate. Its current paused endpoint cannot act as an emergency fallback.

No cutover, push, production write, DNS change, external notification or Vercel removal was performed.
