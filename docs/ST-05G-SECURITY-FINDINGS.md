# ST-05G backend security and transaction safety

Isolated acceptance passed on Shiv. The consolidated Next.js image was built without networking using cached dependencies. No production writes, restarts, pushes, or deployments were performed.

## Findings and changes

- The previous rate-limiter trusted multiple forwarding headers without an explicit trust setting. It now ignores forwarding headers by default. With `TRUST_CF_CONNECTING_IP=1`, only a valid single Cloudflare client address is used. Missing or invalid values use a shared fallback bucket. Enable per-IP trust only after confirming the ingress overwrites the header and clients cannot reach the origin directly. Production proxy behavior was not certified or changed in this task.
- The previous increment and counter read were separate operations. In the isolated baseline, nine simultaneous form requests admitted one within a quota of five. The new implementation reads each request's increment under the same transaction. The acceptance run admitted five and throttled four.
- If rollback fails, the pooled connection is now discarded. Ordinary rollbacks return the connection to the pool. A targeted unit test verified both cleanup paths. The existing Hyperdrive adapter forwards disposal, but no live Hyperdrive deployment was exercised.

## Acceptance evidence

| Suite | Passed | Failed |
| --- | ---: | ---: |
| Isolated security and resource checks | 15 | 0 |
| Focused security and hosting unit tests | 19 | 0 |
| ST-05C contacts | 8 | 0 |
| ST-05D appointments | 25 | 0 |
| ST-05E projects | 20 | 0 |
| ST-05F media, persistence and Chromium | 22 | 0 |
| Total | 109 | 0 |

The isolated checks covered owner login, non-owner rejection, UTC session expiration, hashed tokens, secure cookie attributes, logout invalidation, Origin and CSRF checks, secret-gated automation, strict input, bound quoted text, representative React text escaping, concurrent contact deduplication, cross-service booking locking, transactional outbox failure, generic errors, pool recovery and read-only write rejection. Upload and path protections were exercised by the existing media regression. The stored-text check covered React escaping and a focused rendering-source review.

The two isolated app instances and MySQL shared one internal bridge without published ports. Each had finite memory, CPU and PID limits. The application used a schema-scoped DML account. A synthetic DDL operation was rejected. All disposable containers, networks, volumes and media paths were cleaned up.

## Production and rollout

The live container kept its original identity and start time, remained healthy, and retained `MIGRATION_READ_ONLY=1`. Home, projects and services each returned HTTP 200. The app ran as the unprivileged node user with no-new-privileges, two CPU cores and a 2 GiB memory limit. Its app port had a loopback binding and the database bridge was internal. Docker reported no explicit production PID cap. Production grant metadata showed application-schema SELECT, INSERT, UPDATE and DELETE, with no grant option or global privileges beyond USAGE.

Local image `sha256:13356bbde103498eaf6c555f07a69ea1226e89706e60d96cc9e598e95a5827af`. Any production rollout and decision to enable trusted proxy mode require separate acceptance and authorization.
