# MD-16 — Server Control Final Acceptance Report

- **Task IDs**: `MD-16-01` .. `MD-16-16`
- **Status**: **PASS**
- **Branch**: `feature/phase5-md16-md17-final`
- **Base Commit**: `971d3e8`

## 1. Implemented Functionality

1. **Read-Only Collector & Infrastructure Architecture (`lib/md16-server.mjs`, `app/api/admin/server/[[...path]]/route.js`)**:
   - Reuses authenticated read-only collector storage (`next_control_snapshot` via `storedSnapshot`), `backendHealth()`, `collectorHealth()`, and `resourceSnapshot()`.
   - Zero Docker socket mounts (`docker_socket_mounted: false`), zero SSH access, and zero unrestricted OS shell execution (`unrestricted_shell_disabled: true`).
2. **Separated CPU, RAM, GPU & Storage Reporting**:
   - **CPU (`MD-16-03`)**: Keeps application container CPU (`process_percent`, logical cores) explicitly separate from WSL (`wsl_percent`) and Windows Host (`windows_host_percent`) collector measurements.
   - **RAM (`MD-16-04`)**: Keeps process RSS and container OS memory distinct from WSL (`wsl_used_mib`/`total`) and Windows (`windows_used_mib`/`total`) memory.
   - **GPU (`MD-16-05`)**: Reports NVIDIA GPU utilization %, VRAM used/total MiB, temperature °C, and power (W) gated strictly by the 120s collector freshness window (`fresh`).
   - **Storage (`MD-16-06`)**: Reports `C:`, `D:`, `E:`, `WSL` filesystems independently (`filesystem_independent_not_host_total`), never summing into fake host totals.
3. **Docker, Database, Tunnel & 12 Canonical Services (`MD-16-07` .. `MD-16-10`)**:
   - Sanitizes container summaries (`sanitizeDockerContainers`) stripping environment variables and secret fields.
   - Measures real read-only MySQL ping latency (`SELECT 1`), checks collector-reported PostgreSQL & Cloudflare Tunnel statuses (read-only, non-modifiable).
   - Evaluates the 12 canonical services (`SHIV OS Studio`, `shivpatel.in`, `n8n`, `MySQL`, `PostgreSQL`, `Gaming V7`, `Design Studio`, `WordPress`, `Homarr`, `Dockhand`, `ServerOS`, `Traefik`), reporting `unknown` honestly when absent from the collector snapshot.
4. **Redacted Logs, Health History, Backups & Controlled Operations (`scripts/039-md16-server-control.sql`)**:
   - `getRedactedLogs()` strips `Bearer ...`, `password=...`, secrets, and DB connection credentials.
   - `captureServerSnapshotHealth()` persists health snapshots in `next_backend_health_history` and queues deduplicated alerts into `next_system_notifications`.
   - `next_server_backups` records backup metadata without modifying or restoring backups (`restoration_verified = false`, `"Fresh backup restoration remains unverified"`).
   - `next_server_service_ops` enforces strict service allowlisting (`ALLOWLISTED_SERVICE_TARGETS`), permits `inspect_status` audit logging, and blocks `restart`, `stop`, and `deploy` (`403`) during acceptance.
5. **Frontend Workspace (`/dashboard/server`, `app/dashboard/[[...path]]/server-workspace.jsx`)**.

## 2. Verification Summary

- **Unit & Regression Tests**: `npm test` passed (`497 PASS, 0 FAIL`, including `tests/md16-server.test.mjs`).
- **Next.js Build**: `npm run build` compiled cleanly.
- **Isolated API, Collector & Browser Verification**: Verified 401/403/503 gates, host/WSL/GPU/volume separation, secret redaction (`super_secret_token_999` and `db_pw_123` redacted), 12-service reporting, unverified backup disclaimer, blocked `restart` audit logging, and responsive Chromium UI (`phase5-final-acceptance.mjs` & `phase5-final-browser.cjs`).

## 3. Known Limitations & Safety Disclosures

- **Fresh backup restoration remains unverified.** Do not claim otherwise.
- Container/host metrics absent from the PC collector snapshot remain `unknown` / `unavailable`.
- Destructive controls (`restart`, `stop`, `deploy`) remain intentionally disabled pending separate operational approval.
