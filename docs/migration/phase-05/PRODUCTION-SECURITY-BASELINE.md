# Sasta-Tengo Production Security Baseline & Risk Register

- **As-Of Date (UTC)**: `2026-12-10`
- **Verified By**: Phase 5A Remediation + Phase 5C Isolated Staging + Phase 5D Final Review (`514/514` unit tests, `80` API routes inventoried)

---

## 1. Security Control Baseline

| Control Area | Verified Mechanism | Status |
| :--- | :--- | :--- |
| **Authentication** | Server-side `admin()` verifies 64-hex `shiv_admin` `HttpOnly` cookie SHA-256 hash against `next_sessions` (`expires_at > UTC_TIMESTAMP()`) joined with `users` matching `ADMIN_EMAIL`. Bcrypt (`cost 12`, `$2y$` normalization) + 12-char/72-byte password cap. | **PASS** |
| **Authorization & Session Safety** | `60/60` `/api/admin/*` route files call `admin()`; derived opaque `sessionRef` hashes prevent bearer token exposure during session listing/revocation; cannot self-revoke active session (`409`). | **PASS** |
| **CSRF & Write Freeze Protection** | `40/40` mutating `/api/admin/*` routes call `sameOrigin()` (`sec-fetch-site !== 'cross-site'`, exact `APP_ORIGIN` match). `38/40` call `assertWritable()` (`503` when `MIGRATION_READ_ONLY !== '0'`; `2` remaining POSTs are read/preview ops). | **PASS** |
| **SQL Injection & Transactions** | Parameterized `mysql2` prepared statements (`connection.execute` with `multipleStatements: false`); dynamic table/field writes restricted to server-fixed allowlists; `FOR UPDATE` + optimistic `version` checks (`409`). | **PASS** |
| **XSS & CSV Formula Safety** | CSP (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`), strict Markdown AST rendering without `dangerouslySetInnerHTML` (`javascript:` stripped), `X-Content-Type-Options: nosniff`, `buildCsv()` neutralizes CWE-1236 formula prefixes. | **PASS** |
| **SSRF & AI Runtime Validation** | [md12-models.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/lib/md12-models.mjs) enforces literal `http/https` private/localhost checks + explicit `AI_RUNTIME_ALLOWLIST` matching and rejects redirects. | **PASS** |
| **Rate Limiting** | Sliding-window DB rate limiter ([rate-limit.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/lib/rate-limit.mjs)) keyed on `RATE_LIMIT_SECRET` and trusted client IP (only trusts `CF-Connecting-IP` when `TRUST_CF_CONNECTING_IP=1`). | **PASS** |
| **Media & Upload Restrictions** | Private/unauthenticated admin media blocked (`401`); extension + MIME + magic-byte validation (`sharp` / signature checks), executable extensions (`.sh`, `.js`, `.html`) rejected, tarball extractor rejects `..` & symlinks. | **PASS** |
| **Webhook & Callback Auth** | Constant-time `timingSafeEqual` Bearer token verification (`CONTROL_ROOM_PUSH_KEY`, `AUTOMATION_CALLBACK_KEY`, `>=32` chars); fail closed `503` when unset. | **PASS** |
| **Container & Port Isolation** | Prod app binds `127.0.0.1:13003` only; `shiv-master-mysql` binds `127.0.0.1:3307`; `postgres_shared` binds `127.0.0.1:5432`; app runs as unprivileged `USER node` (`no-new-privileges:true`, `2048m` RAM / `2.0` CPU, `read/write` only on `/app/media`). | **PASS** |
| **Backup Encryption** | `STP4GCM1` AES-256-GCM authenticated encryption; strict `0600` key file permissions checked with `O_NOFOLLOW`; zero keys inside backup archives. | **PASS** |
| **Secret Redaction & Headers** | `Cache-Control: private, no-store, max-age=0` on `/api/*`, `/dashboard/*`, `/master-assets/*`; Server Control logs/snapshots strip `Bearer`, `password=`, and container env arrays. | **PASS** |

---

## 2. Known Security & Operational Risk Register

1. **Action-Level Branch Coverage Gap (FIX-02)**: Representative anonymous probes verified `60/60` admin files, while exhaustive per-subpath fuzzing across every catch-all branch (`[[...path]]`) remains partially sampled.
2. **`MIGRATION_READ_ONLY=0` on Current Live Prod**: Live `serveros-sasta-tengo-app-1` runs with `MIGRATION_READ_ONLY=0` while `Dockerfile`/`compose.yaml` default to `1`; cutover runbook mandates starting at `1` during verification before approved transition to `0`.
3. **Unauthenticated Draft Webhook in Inactive `JOB-00` (n8n)**: Historic n8n audit flagged inactive `JOB-00` webhook lacking auth; remains **inactive/unpublished** and must stay disabled until audited.
4. **Same-Host Backup/Key Residency (`DEFERRED — OPERATOR ACCEPTED RISK`)**: WSL and `E:\` reside on the same Windows 11 physical chassis (`~/.config/sasta-tengo/backup-keys/` `mode 600` / dir `700`). Independent off-host key escrow is waived as a current deployment gate per operator risk acceptance and tracked as a future infrastructure improvement (not `PASS`).
5. **NPM Audit Offline Boundary**: Lockfile dependencies compiled cleanly (`pnpm install --frozen-lockfile`), while continuous automated vulnerability alerts (`pnpm audit` online DB feed) require periodic online CI/operator review.
