# Sasta-Tengo Production Monitoring and Maintenance Plan

- **As-Of Date (UTC)**: `2026-12-10`
- **Operational Scope**: Self-hosted `serveros-sasta-tengo-app-1`, `shiv-master-mysql`, `/mnt/e` backup storage, Cloudflare Tunnel, n8n (`n8n.shivpatel.in`), and Gaming V7 host timers.

---

## 1. Daily Checks

- **Container Health & Uptime**: Verify `docker ps` reports `serveros-sasta-tengo-app-1` (`healthy`), `shiv-master-mysql`, `postgres_shared` (`healthy`), `n8n`, and `traefik` running with `0` unexpected restarts (`docker inspect --format '{{.RestartCount}}'`).
- **Database & Endpoint Probes**: Verify `curl -fsS -I http://127.0.0.1:13003/` and `GET /api/v1/projects` return `200`; verify Cloudflare edge `https://shivpatel.in/` & `https://studio.shivpatel.in/` return `200`/`307`.
- **Disk Space**: Check `df -h / /mnt/e` alerts if root WSL exceeds `75%` (`>750 GB`) or `E:\` exceeds `80%`.
- **Logs & Errors**: Inspect `docker logs --since 24h serveros-sasta-tengo-app-1` and MySQL error logs for `ECONNREFUSED`, unhandled exceptions, or `5xx` spikes.
- **Backup Success**: Once scheduled backup timer is approved and enabled, confirm latest timestamped folder exists on `/home/patelsastatengo/server-recovery/sasta-tengo/` and `/mnt/e/ServerBackups/Projects/sasta-tengo/`.
- **Collector Freshness** (once `shiv-collector.timer` / `shiv-master-push.timer` approved): Verify `next_control_snapshot` updated within `120s` and `/api/overview` returns `200` (not `503`).

---

## 2. Weekly Checks

- **Backup Checksum Verification**: Run `(cd <LATEST_PRIMARY_BACKUP> && sha256sum -c SHA256SUMS)` and `(cd <LATEST_E_BACKUP> && sha256sum -c SHA256SUMS)` (`4/4 OK`).
- **n8n Workflow Failures**: Inspect n8n execution history read-only for recurring errors (e.g., `JOB-01` `E25st6cd3sl4pa2r` errors observed during Phase 5D).
- **GPU & Collector Alert Trends**: Review `shiv-gpu-alerts.timer` / RTX 3080 VRAM occupancy (keep generation workloads bounded below `80%` threshold).
- **Rate-Limit & Security Logs**: Spot-check `next_rate_limits` and failed `401`/`403` bursts in access/Traefik logs for brute-force or CSRF probes.

---

## 3. Monthly Checks

- **Isolated Restore Rehearsal**: Execute `./scripts/phase5/verify-phase5b-backup.sh --verify <LATEST_E_BACKUP> <ESCROW_KEY>` to verify real MySQL 8.4 restore, `CHECK TABLE`, and media hashes in isolation.
- **Dependency & Security Review**: Run `pnpm audit`, review `npm test` (`514` tests), and audit `next_schema_migrations` ledger consistency.
- **Key Storage & Access Review**: Confirm active sessions (`next_sessions`), verify `~/.config/sasta-tengo/backup-keys/` (`mode 700`) and `.key` files (`mode 600`) remain separate from backup folders, and note independent off-host escrow (`DEFERRED — OPERATOR ACCEPTED RISK`) as a future infrastructure improvement when hardware becomes available.
- **Disk Capacity & Retention Prune Review**: Run `python3 scripts/phase4/retention-plan.py` (`plan_only`) cleanly; delete expired backup sets only with explicit operator approval.
