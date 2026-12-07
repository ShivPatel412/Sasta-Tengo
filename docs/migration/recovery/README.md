# Studio recovery • NO-GO

Eight of 20 readiness criteria pass (40%). Eight are partial, three are blocked and one fails. Two former blockers moved to partial after recovering source data and private media. Full integration and cutover acceptance remains open.

## Recovery milestones

| Task | Result |
|---|---|
| R01 backups | Recovered the older E: WSL image by opening VHDX read-only through a private user-space file and inspecting ext4 without mounting the historical OS. Recovered historical runtime configuration, archive photos, a 25-table local MySQL physical backup, and prior deployment evidence. Authenticated Vercel metadata confirms production source 37ef8888 and the recorded historical aliases. Recovered source credentials reached the remote MariaDB over verified TLS, and its six IDs match the apex API. Exported 31 base tables in a consistent read-only snapshot and restored 122 rows, including 28 binary V7 assets, in disposable MySQL. The previous encrypted backup and the new encrypted E: recovery package passed checksum checks. |
| R02 reconciliation | Compared all 31 shared tables against 35 on Shiv, including JSON-vs-LONGTEXT differences and indexes. The raw-source rehearsal retained IDs 4, 5 and 6, preserved local IDs 1–3, and rejected conflicting rows without overwriting. It passed replay, rollback, login and persistence checks. Proposed 7→1 identity mapping still needs review of divergent metadata. Other private records, outbox ownership, sessions, and provider references require per-table decisions before a production merge. |
| R03 media | Recovered 36 historical private Blob JPEGs for all 36 source photo URLs. Sizes, MIME type and export SHA-256 verify for each. Stored normalized bytes differ from original upload hashes as expected from the historical adapter. Recovered eight archived local photo files matching all eight local storage keys, and three project assets with matching content-hash filenames. Kept all assets private. Application album/import workflows, original upload-byte equivalence, and complete public cover/gallery recovery remain unverified. |
| R04 schedules | Both archived Vercel recipes and tracked history contain no cron definitions. Authenticated project and deployment views did not expose settings for cron. Existing timers and paused mail gates remain unchanged. A source schedule export or explicit confirmation that none existed is still needed before choosing a single owner. |
| R05 configuration | Recovered the historical config and checked 45 Vercel variable/target entries with decryption off. The app runtime is unchanged. Archive secrets stay protected. Validated remote DB and one private Blob connection only. The alternate archived DB profile no longer resolves. |
| R06 backend | Prior isolated HTTP, n8n, TLS SMTP sink, and webhook evidence retained. New stage pass covers raw-source reconciliation, real staging DB login and logout. Real outbound callbacks and delivery remain unverified. |
| R07 dashboard | Phase 10 verified six staged comparison pairs and 12 authenticated module routes. Historical Instagram Studio screenshots are now recovered privately. They are local historical captures, with no proof of production visual parity. The current private photo backend still needs restoration and authorized end-to-end testing. |
| R08 providers | Verified Vercel production lineage, historical MariaDB TLS, and private Blob reads. Cached Wrangler credentials returned HTTP 403. Real SMTP, Supabase, Drive and worker/WhatsApp callbacks remain unverified. |
| R09 fallback | Built a revision-labelled self-hosted fallback from f64a5e9 using cached locked dependencies. Isolated functional gates rejected a bad candidate, switched the fallback into service, and recovered the previous route. Historical and original-source database restores and encrypted media hashes were verified. Vercel returns 402. |
| R10 deployment | GitHub-to-ServerOS automatic gated deployment remains blocked on operator-visible home ServerOS configuration, lint/type gates and an authorized isolated Git-to-ServerOS exercise. No branch push or managed setting change. |
| R11 security and monitoring | Proposed HTTP/schema, DB, container and tunnel monitor passed all seven live read-only checks and detected a simulated outage with a failing exit code. npm's registry advisory lookup returned no entries for 77 detected locked package versions. This query does not cover OS/container packages, access policies or the full live environment. Continuous scheduling, credential escrow and alerts remain unverified. |
| R12 drills | Verified disposable historical and original-source MySQL restores and internal application/routing recovery. Docker daemon, ServerOS, Tunnel, Windows and WSL disruptive recovery drills still need a spare host or approved maintenance. |
| R13 assessment | Re-scored all 20 criteria below. Production stays healthy and read-only, and no data, ingress, release or Vercel resource was changed. |

## Acceptance criteria

| # | Criterion | Result |
|---:|---|---|
| 1 | Live website and login availability | PASS |
| 2 | Staged historical-source visual comparison at three viewports | PASS |
| 3 | Staged authentication and access guards | PASS |
| 4 | Staged core CRUD, forms, appointment and outbox | PASS |
| 5 | Staged GitHub approval and revision synchronization | PASS |
| 6 | Local database and media backup restoration | PASS |
| 7 | Gated traffic rollback rehearsal | PASS |
| 8 | Candidate runs without Blob SDK | PASS |
| 9 | Exact deployed visual baseline and all modules | PARTIAL |
| 10 | Complete API contract parity | PARTIAL |
| 11 | Production routing and trusted private access | PARTIAL |
| 12 | Live integrations and callbacks | PARTIAL |
| 13 | Performance and continuous monitoring | PARTIAL |
| 14 | Production security sign-off | PARTIAL |
| 15 | Complete source data reconciliation | PARTIAL |
| 16 | Historical originals and galleries in working self-hosted modules | PARTIAL |
| 17 | Studio and external communications live parity | BLOCKED |
| 18 | Authoritative cron ownership and duplicate-free cutover | BLOCKED |
| 19 | Verified gated GitHub-to-ServerOS deployment | BLOCKED |
| 20 | Original Vercel operational rollback | FAIL |

## Evidence and release gate

- [Source inventory](original-db-inventory.txt), [schema and counts](schema-reconciliation.txt), [source restore](source-restore.txt), [historical local restore](historical-mysql.txt), [raw-project reconciliation](raw-project-reconciliation.txt).
- [Private media verification](media-match.txt), [encrypted E: package](recovered-backup.txt), [backup roundtrip](backup-roundtrip.txt).
- [Vercel production baseline](vercel-baseline.txt), [configuration names](vercel-environment-names.txt), [staged screenshot comparisons](../phase-03/README.md), [API and integration evidence](../phase-04/README.md).
- [Fallback image](fallback-image.txt), [rollback test](fallback-stage.txt), [monitor](monitor-verification.txt), [dependency lookup](dependency-audit.txt), [live verification](production-verification.txt).

Protected raw exports, private screenshots, images, credentials and recovery keys stay outside Git. E: receives encrypted recovery bytes and checksums only. The recovery key is currently separate on Shiv. Verify independent key escrow before relying on the archive for loss of the host.

1. Review the proposed identity mapping using the archived raw records. Identify which service owns each of the five historical mail jobs and each writer. Keep mail delivery, auto-publish, production writes and original session imports disabled. Finish reconciliation for all agreed tables and test private media and provider callbacks in isolated staging.
2. Verify home ServerOS gated promotion from an exact SHA. With approved merge and push authority, use a dedicated staging ref first and verify immutable SHA, frozen lockfile, configured lint/type checks, integration tests and image provenance. Stage a digest-pinned service behind the private router and retain the previous image and effective route. Rehearse remaining host failure scenarios and monitor alerts.
3. At a separately approved change window, snapshot the source and destination with archived checksums and recovery keys. Freeze authorized writers, recheck fingerprints, apply the approved reconciliation transaction and keep Studio read-only. Approve traffic activation separately if the read-only acceptance passes. Enable writes or notifications only under their designated approvals.
4. Emergency rollback preserves the existing Studio rule to http://127.0.0.1:13003 and the current container image. Restore that rule and prior configuration if any switch is approved and fails. Confirm the previous image, login, API project count and read-only gate. If data was changed, restore the paired backup into a fresh DB/media target and reconcile accepted writes before rerouting. Do not use the paused Vercel endpoint as a fallback.
5. Request explicit production cutover authorization after all gates pass. Request separate authorization for Vercel removal only after a successful soak and independent rollback verification.

NO-GO remains in effect. No production approval is implied by this recovery work.
