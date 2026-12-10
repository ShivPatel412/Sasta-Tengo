# BE-10 — Implemented; Pending independent verification
Prepared Dockerfile health/default safety changes and deployment/phase4/compose.example.yaml; NOT applied to ServerOS/running Compose.
- Existing locked pnpm install and Node 22 builder/runner retained. Non-root runtime retained. Container readiness executes local homepage HEAD and DB SELECT, exposes no public monitoring route.
- Immutable accepted release image must be supplied; existing private database network and operator-supplied existing Traefik frontend network; only application port binds host loopback. No database ports.
- Existing media bind preserved; no volume creation/deletion or initialization. Prepared CPU/RAM/PID bounds, capabilities dropped, no privilege gain, read-only rootfs and limited writable cache/tmpfs.
- Protected 0600 env file outside Git uses existing ServerOS/Docker environment mechanism. Never expand/print an effective config containing secrets in public logs. Filled examples must remain outside repository.
- Defaults force migration review, SMTP off and automatic project publication off. This task does not change the live values.
- Traefik/Tunnel remain operator-owned. No router, hostname, DNS or Tunnel modifications in this recipe.
- No implicit schema migration at build/start. Apply approved additive master migrations 016,017,019 separately; optional 018 belongs to existing Job Hunter Supabase only.
- Base image tag is not a cryptographic dependency pin; operator must select an approved immutable base digest before calling a build reproducible. No image lookup/download/build performed.
- Compose single-service replacement is not promised zero downtime. Separate accepted candidate, healthy previous image/config capture and approved traffic switching are required.
- Rollback: restore previous immutable image plus its protected env/config and existing media mount under a separate approved change. Do NOT run down -v or destructively restore DB/media. Added tables remain backward compatible; recover accepted post-cutover writes before any restoration.
- Independent checks must cover read-only-rootfs Next cache behavior, user/media permissions, existing network membership, resource/health limits, startup and rollback. No such checks executed here.
