# Sasta-Tengo Phase 5 Known Limitations & Blockers Register

- **As-Of Date (UTC)**: `2026-12-10`

---

## 1. Critical Blockers Preventing Immediate Phase 5 Closure

1. **Production Deployment Not Executed (Phase 5E Blocked at Task 1)**:
   - Explicit operator deployment approval, historical data reconciliation sign-off, and `MIGRATION_READ_ONLY` cutover governance have not been granted; therefore Phase 5E halted at Task 1 (`NO-GO`) and Phase 5F stopped at Task 1 (`BLOCKED`).
2. **Independent Off-Host Recovery-Key Escrow (`DEFERRED — OPERATOR ACCEPTED RISK`)**:
   - Primary backup (`~/server-recovery/sasta-tengo/`) and secondary backup (`/mnt/e/ServerBackups/Projects/sasta-tengo/`) are separated across WSL and `E:\`, with local recovery keys stored strictly separately in `~/.config/sasta-tengo/backup-keys/` (`mode 600`, dir `700`). Because suitable external encrypted USB/off-host storage is currently unavailable, the operator formally accepts the same-host physical recovery risk and waives off-host key escrow as a current deployment blocker. Recorded as a future infrastructure improvement (`DEFERRED — OPERATOR ACCEPTED RISK`, not `PASS`).

---

## 2. Live Integration & Operational Limitations

3. **PC Status Collector Disconnected (`/api/overview` returns `503`)**:
   - `shiv-collector.timer` and `shiv-master-push.timer` are `disabled/inactive`; `/var/lib/shiv-control/snapshot.json` is stale from `2026-12-04`; `/opt/shiv-control/push_snapshot.py` still points to `www.shivpatel.in`; and `CONTROL_ROOM_PUSH_KEY` is unset on `serveros-sasta-tengo-app-1`.
4. **Local AI Runtimes Unconfigured (`MD-12` Live Inference Unavailable)**:
   - Zero Ollama/llama.cpp/vLLM processes active on ports `11434`, `8080`, `1234`. RTX 3080 had `6,072 / 10,240 MiB` VRAM used (~`4.17 GiB` headroom). Streaming verified with mock/staged providers only (`FIX-03`/`FIX-04`).
5. **n8n Workflow Parity & Active Error (`JOB-01`)**:
   - Live n8n `JOB-01-Discover` (`E25st6cd3sl4pa2r`) has recurring execution failures; `v7-production-progress.timer` is disabled (leaving `0` `next_v7_*` rows in live MySQL); and several legacy workflow IDs (`ShivPhotoPosts01`, `OAlcoDTP5kNRFgrp`, `uFAzLSFG7vb8GLXl`, `L3yhy79MTMjELUqZ`) did not match live `SHIV OS` search results.
6. **Quarantined Historical Data Awaiting Operator Decision**:
   - Projects `4..6`, project `1` vs `7` ID/metadata variance, `28` historical Studio JPEGs, `3` contacts, `2` appointments, `6` automation drafts, and `28` historical V7 assets remain isolated in recovery archives.
7. **Automated Backup Scheduler Not Enabled**:
   - Backups currently run manually (`phase5b-20261210T042934Z`); daily automated encrypted backup scheduling awaits operator approval.
8. **Pre-Existing Exited/Staging Containers Preserved**:
   - `37` pre-existing exited Docker containers and pre-existing staging/recovery containers (`md02-sales-mysql-test`, `sasta-db03c-restore`, `sasta-manual-recovery-1796666484`) remain on host untouched under strict no-unapproved-deletion constraints.
