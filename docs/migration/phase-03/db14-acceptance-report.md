# DB-14 — Full staging acceptance
Date: 2026-12-08. Overall **PARTIAL / NO-GO**. DB-15 remains **HOLD**.

## Executive summary
Completed authenticated encrypted E: backups, unified database verification, final-image isolated backend testing, actual local Cloudflare workerd execution and isolated recovery rehearsal. Fixed two public-routing defects. Mandatory trusted client identity and protected remote staging-chain acceptance remain open. No production cutover, live record mutation, Worker/DNS deployment, notification dispatch, Vercel change or DB-15 work.

**Safety discrepancy:** the existing production container reports MIGRATION_READ_ONLY=0 and MAIL_DELIVERY_ENABLED=0. Left unchanged because DB-14 forbids production configuration changes. The requested production read-only baseline cannot be certified. The production image revision label is unknown; the supplied previous Git SHA is a recovery reference, not independently verified deployed identity.

## Environment and checkpoints
- Verified Shiv; repository /home/patelsastatengo/projects/sasta-be01-ci.
- Initial local recovery/be01-ci and remote recovery/db14-public-routing: 1dba302c38a91dbe342f7f39263f97c190272c47.
- Local branch recovery/db14-acceptance. Only remote recovery/db14-public-routing is authorized.
- Verified routing-fix/image source checkpoint: f1c39d9af664e213cf0f3a530266dee4c4edb844.
- Supplied previous production commit: b966a33e4c1581134b71b52bd8091259153ce455.
- Verified image: sha256:d0ac5c82356b46ec9516ba1e97fcb9f8bcb7e83c2b9918eb90a5c78c171176eb. Exact revision: [image-id](db14/image-id.txt).
- Production IDs, start times, health, binding and HTTP probes: [production-safety](db14/production-safety.txt).
- Unified database sasta-db03c-restore / restore_reconcile inspected read-only. Synthetic writes occur only in new disposable databases.
- Initial GitHub CI: Verify migration run 48036604677 succeeded against 1dba302. Verified source push CI: Verify migration run 48040566490 succeeded against f1c39d9af664e213cf0f3a530266dee4c4edb844. Workflow runs locked dependency install, regression and build only; it has no deployment step. Final evidence-only commit/run are reported at handoff and available in review-branch GitHub Actions history.

## Task status
| Task | Description | Status | Evidence |
|---|---|---|---|
| DB-14A | Encrypted secondary backup | PASS | [backup](db14/backup.txt), [restore](db14/restore-rehearsal.txt), [media recovery](db14/rollback-results.txt) |
| DB-14B | Duplicate project resolution | PARTIAL | Seven retained separately; ID 1 has unique history; two JPEG owners unresolved; [ownership](db14/media-ownership.txt) |
| DB-14C | Unified database integrity | PASS | [audit](db14/database-integrity.txt), [script](db14/audit-staging.sh) |
| DB-14D | Backend integration testing | PASS, scoped to isolated backend | Final-image suite and integration evidence below; remote proxy acceptance separate |
| DB-14E | Cloudflare staging routing | PARTIAL / FAILED GATE | [workerd](db14/workerd-results.txt): 18 PASS, 1 FAIL (client identity); real protected Tunnel path untested |
| DB-14F | GitHub and CI verification | PASS for source checkpoint; final evidence commit checked at handoff | Source f1c39d9 CI run 48040566490 success; 282 regressions, build, dependency and isolated acceptance pass |
| DB-14G | Rollback rehearsal | PARTIAL | SQL/media/previous image/database recovery pass; actual remote routing reversal untested |

## Database and reconciliation
27 InnoDB tables; 27 primary keys. Complete columns/indexes/unique constraints/foreign keys/collations recorded. CHECK TABLE EXTENDED passes. Auto-increment next values exceed populated maxima. JSON checks pass for project galleries/technologies, experience lists and V7 dossier/event payloads; native JSON fields enforce validity. Mutex id=1 exists. One account has bcrypt password format; owner credentials were not used. Synthetic owner/member/session testing is separate.

| Records | Count |
|---|---:|
| Projects | 7 |
| Experience | 3 |
| Categories | 5 |
| Users | 1 |
| Dashboard preferences | 1 |
| Pending automation drafts | 3 |
| Workspace tasks | 0 |
| Education/services | 0 each |
| Historical contacts/appointments/outbox/sessions | 0 each |
| V7 assets/dossiers/candidates/heads/source requests | 28/2/2/1/3 |
| V7 total | 36 |

All 28 asset IDs equal SHA-256(bytes). Candidate/dossier composite identity, heads/dossiers, request owners, preference owners and draft project links have zero orphans. Full 27-table row counts are in the audit. Eight retired Instagram tables remain excluded. No historical requests/jobs/outbox replayed. Real booking catalog configuration is not certified: restored services is empty; acceptance uses synthetic active/inactive services.

IDs 1 and 7 share title/category but lack a corroborating shared repository/media identity. ID 1 contains unique team/mentor history and a different technology list. ID 7 contains the repository, cover and longer implementation description. Three pending automation drafts have NULL project_id, and workspace has no implicit project references. Retained both unchanged under the seven-record staging policy. No destructive canonicalization; public duplicate decision remains unresolved.

Two recovered JPEG filenames have no matching reference in the backed-up SQL exports. Neither was assigned by visual guess. Original bytes remain preserved in verified media backups. Reconciliation policy and manual evidence are untouched.

## Backups
Destination: /mnt/e/ServerBackups/Databases/Sasta-Tengo/DB14/20261208T101412Z/.
- db14.tar.gz.gcm contains unified SQL, all three original Hostinger exports, original encrypted local backup, persistent media, original source checkpoint and encrypted runtime configuration.
- source-config-manifest.tar.gz.gcm contains corrected source archive/checkpoint, migration manifest, Cloudflare version/Hyperdrive readback, runtime configuration and candidate dotenv files where present.
- AES-256-GCM, independent nonces and authenticated header. Separate 256-bit key under protected ~/.local/state/sasta-tengo/db14/keys/, mode 0600. No key/credential committed or printed.
- Ciphertext SHA256SUMS verified; both archives decrypt and byte-compare successfully. Original bundle inner checksums passed. Unified SQL restored into fresh isolated MySQL; all 27 tables pass checks. Restored media byte-compares equal to live media.
- Filenames, sizes and exact SHA-256: [backup evidence](db14/backup.txt).
- Original backups preserved. The original local encrypted backup also requires its existing separate key.
- Off-host key escrow/disaster recovery is unproven: losing the WSL disk without separately secured keys can prevent E: archive recovery. No assertion that every historical provider database was independently restored.

## Executed tests
- **282 PASS, 0 FAIL** source tests, including three new routing regressions: [regression](db14/regression.txt).
- Production build passes: [build](db14/build.txt).
- Registry-backed pnpm production audit: **0 vulnerabilities**, 42 production and 35 optional dependencies: [dependency check](db14/dependency-check.txt).
- Final-image appointments: **25 PASS, 0 FAIL**: [results](db14/verified-st-05d-appointments.txt).
- Final-image projects/categories: **20 PASS, 0 FAIL**: [results](db14/verified-st-05e-projects.txt).
- Final-image media: **20 route PASS, 0 FAIL**, plus persistence and Chromium display: [results](db14/verified-st-05f-media.txt).
- Final-image security: **14 API PASS, 0 FAIL**, plus Docker isolation check: [results](db14/verified-st-05g-security.txt).
- Additional actual HTTP/SQL groups: [final results](db14/verified-integration-results.txt), [runner](db14/integration-stage.sh), [checks](db14/integration-stage.mjs). Covers synthetic login, covers/galleries, dedup, draft approval/stale revisions, category filtering, immediate public synchronization, experience CRUD/logo URL, project requests, forms, RSVP, persistent outbox, paused dispatch and authenticated synthetic WhatsApp callbacks/replay prevention.
- Security covers cookies/logout, expiry/non-admin rejection, CSRF, bound SQL/text rendering, read-only rejection, concurrent quotas, two-instance contact dedup/outbox, global booking mutex, rollback/pool recovery and least privilege.
- Media covers JPEG/PNG/GIF/WebP, decode/pixel/size limits, traversal/symlinks, atomic concurrent dedup, gallery/cover round-trip, automation upload, private restrictions, persistence and browser decoding.
- Write tests have internal Docker networks/no published database ports and synthetic records. SMTP off; no live n8n/social/WhatsApp dispatch.
- Harness repairs: mysqlcheck absent, replaced by executed CHECK TABLE EXTENDED. Readiness waits use TCP plus target schema. Experience endpoint is plural /api/admin/experiences, returns 200. Initial cached image assembly inherited .next because .dockerignore excluded fresh artifacts; corrected private-context builder clears inherited code and includes the current completed build. Only verified-* logs count as final-image evidence. Failed earlier logs retained.
- Candidate build uses cached dependencies and --network=none, no package/image downloads.

## Cloudflare staging
Cached Wrangler 4.171.0/workerd ran locally, not only mocked Node tests. Forwarding helpers make real HTTP subrequests to a loopback synthetic origin; assets use the existing frontend export. The harness replaces the fixed production destination specifically to prevent synthetic writes reaching Studio.
- **18 PASS, 1 FAIL**. Verified four public reads, three write bodies/methods, credential isolation, allowlist/private denial, static assets, hash-verified media/cache, dashboard redirect, origin rejection, upstream redirects, actual 15-second timeout, outage 503, single POST attempt/no replay and denied CORS preflight.
- Fixed dashboard redirect retaining development port.
- Fixed cross-origin writes losing Origin: mismatched Origin/cross-site Fetch Metadata now rejected before origin contact; permitted Origin preserved.
- Failed mandatory gate: original client identity absent at backend. Do not blindly copy caller-supplied CF-Connecting-IP/X-Forwarded-For. Authenticated trusted-proxy identity and per-client quota tests across the real chain remain required.
- Protected remote Worker→Tunnel→Traefik→candidate→cloned database path untested. No separate protected candidate origin was established; fixed production Studio must not receive synthetic writes.
- Exhaustive authorized CORS and remote staging routing reversal remain unverified.
- Read-only deployment listing succeeded; last listed Worker version 49136bb1-aebd-4429-91da-8fc090239d24, 2026-12-08: [versions](db14/cloudflare-versions.txt). Hyperdrive readback is encrypted. No production binding/route/DNS change.
- MySQL Docker binding is loopback 127.0.0.1:3307. No internet-facing database binding; no external firewall/port-scan assertion.

## Rollback rehearsal
[Evidence](db14/rollback-results.txt), [runner](db14/rollback-stage.sh).
1. Verify ciphertext checksums; decrypt using separate key and archived crypt.mjs. Require successful authenticated completion before extraction; verify inner checksums.
2. Create fresh internal-network MySQL/no public ports. Wait for TCP/schema readiness; restore unified.sql into separate restore_reconcile. Never overwrite production.
3. Check all tables, counts, V7 hashes/relationships and mutex.
4. Extract media to separate protected directory; byte-compare, mount read-only.
5. Start retained previous image sha256:0903c770cb883f06ace2b850092379be834a71201731acb3a794220b03e05036 against clone, MIGRATION_READ_ONLY=1, MAIL_DELIVERY_ENABLED=0. Verified 7 projects/3 experience rows.
6. Stop only isolated DB: verified sanitized HTTP 503. Restart only that DB: API recovers. No replay/notifications.
7. Remove only owned rehearsal containers/network/volumes.
8. Future traffic rollback requires separate approval and actual staged Worker/Tunnel reversal. Existing Worker/Hyperdrive preserved, but no remote rollback performed.

No production RTO certified. Previous image retained locally, not exported as independent encrypted image backup. n8n database/workflows and Gaming workers untouched; their independent recovery not rehearsed. Because production currently permits writes, future restoration requires accepted-write reconciliation, not overwriting with this staging snapshot.

## Risks and blockers
1. Production read-only baseline discrepancy requires separately scoped authorization.
2. Trusted original-client identity/per-client rate limiting and actual protected remote chain acceptance.
3. Authoritative duplicate-project identity/publication decision and JPEG ownership.
4. Actual remote traffic rollback/outage rehearsal.
5. Exact deployed production SHA (label unknown), off-host key recovery and broader infrastructure recovery prerequisites.
6. Public APIs remain HTTP 200 via curl; apex returns 6 projects, Studio/local return 3, isolated unified staging has 7. Python urllib probes were denied by the public edge; curl probes succeed. No cutover or data rewrite attempted to conceal the existing discrepancy.

## Files and protection
Application: hosting/public-worker.mjs. Targeted tests: tests/db14-forwarding.test.mjs. Other additions: this report and docs/migration/phase-03/db14/ evidence, isolated test/build runners and recovery instructions. No database reconciliation policy change or modification to manual reconciliation evidence/unrelated worktrees. Only review-branch push permitted.

**Decision: NO-GO. DB-15 and production cutover remain on HOLD.**
