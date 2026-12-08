# BE-06.08 / BE-12 — Prepared; Pending independent verification
No tests, lint, syntax checks, builds, benchmarks, health probes, backups or restoration executed in this implementation task. Prior 330/330 result is historical input only and is not a result for this code.

## Execution boundary
Use a NEW synthetic isolated database/application and temporary media root. Never use existing unified staging records or the production DB/media mount for writes. Label app sasta.phase4.role=acceptance, DB sasta.phase4.role=acceptance-database; names phase4-*; schema phase4_*; networks internal, no published ports. Fixture owner phase4-admin@example.invalid; APP_ORIGIN=http://127.0.0.1:3000. Mail/publication off, all integration keys synthetic- prefixed or absent. No real automation/provider calls.
run-isolated-acceptance.sh defaults to plan; --execute needs PHASE4_ACCEPTANCE_APPROVED=1, PHASE4_ACCEPTANCE_APP and PHASE4_SYNTHETIC_PASSWORD. It refuses production-like targets and runs the prepared HTTP/SQL client inside the isolated app.
Existing st-05d/e/f/g fixture scripts now include migration 017; they were not run. Stage complete required schema 000/001/002/003/006/014/016/017/019 and media/support prerequisites according to existing migration history; do not blindly apply fresh schema files to existing databases. Optional 018 is Supabase-only.

## Independent checklist
| Area | Prepared coverage / required independent work |
|---|---|
| Public/admin/auth | Existing suites plus phase4-backend.acceptance.mjs: login/logout, unauthorized/CSRF, persisted synthetic contact, project CRUD and immediate public reads. Independently cover expired/non-admin sessions and read-only rejection using existing security fixtures. |
| Media | Existing BE-05/st-05f coverage retained; independently run safe upload/decode/hash/dedup/variant/permission/streaming tests in temporary storage. |
| Automation | phase4-workflow-config, automation, reliability, github-discovery tests; inspect exported credential references without values. Exercise callback begin/version/terminal replay/availability and rate-limit paths with fake providers. |
| Gaming | phase4-gaming-status and existing V7/V7.1/framing/private preview tests. Numeric quality/confidence stays in existing dossier endpoint. Synthetic feed only; no render/resume/start/publish. |
| Job Hunter | Existing job-hunter-actions and new phase4-job-preparation tests. Synthetic/mock Supabase/n8n fixtures for discovery/dedup/score/resume/application/interview/follow-up/history. Never submit applications. |
| SMTP | Existing mail tests updated for explicit enable and manual hold. New phase4-notifications tests; use injected fake transport only. Cover concurrent claims, failure after recipient acceptance, preferences, suppressions and retry limits. No real email. |
| Transactions/failures | Existing st-05g plus additive outbox claims; inject rollback, pool failure and missing migration/config; check no duplicate effects. |
| Monitoring | phase4-monitoring tests and synthetic health snapshots; verify auth/no secrets, correlation headers and bounded metrics/history. |
| Deployment | phase4-deployment-config tests; independently build locked image, check read-only rootfs/cache/media/user/network/resource limits and ServerOS compatibility. Do not deploy without separate approval. |
| Recovery | phase4-backup-crypto tests use temporary synthetic bytes only; later authorize small encrypted capture/restore rehearsal. Tamper/no-overwrite/key permissions, safe media extraction and rollback require independent execution. |

Provider-bound acceptance needs approved synthetic fixtures/contract exports, valid private configuration, isolated provider routes and independent authorization. Checklist preparation is not acceptance. No Phase 5 UI work.
