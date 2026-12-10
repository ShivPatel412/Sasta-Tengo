# Sasta-Tengo Backup and Retention Policy

- **As-Of Date (UTC)**: `2026-12-10`
- **Backup Engine**: [backup-create.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-create.sh), [backup-crypto.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-crypto.mjs) (`STP4GCM1` AES-256-GCM), [verify-phase5b-backup.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase5/verify-phase5b-backup.sh)

---

## 1. Current Verified Backups & Storage Capacity

- **Primary Backup Location (`/home/patelsastatengo/server-recovery/sasta-tengo/`)**:
  - `phase5b-20261210T042934Z/` (`master.sql.gz.gcm` `9,582 B`, `media.tar.gz.gcm` `205,265 B`, `runtime.json.gz.gcm` `3,724 B`, `source.tar.gz.gcm` `12,205,985 B`, `SHA256SUMS` verified `4/4 OK`).
  - Older pre-Phase-5 snapshot `20261207-155210/` preserved untouched (`database.sql.gz`, `media.tar.gz`, `SHA256SUMS`).
  - Host capacity (`/`): `1007G` total, `727G` free (`24%` used).
- **Secondary Backup Location (`/mnt/e/ServerBackups/Projects/sasta-tengo/`)**:
  - `phase5b-20261210T042934Z/` (`4/4` encrypted `.gcm` archives + `SHA256SUMS` + metadata verified `4/4 OK`; end-to-end isolated MySQL restore from E: copy passed in Phase 5B).
  - Capacity (`/mnt/e`): `3.7T` total, `3.4T` free (`9%` used).
- **Recovery Key Separation**:
  - Directory `/home/patelsastatengo/.config/sasta-tengo/backup-keys/` (`mode 700`), key `phase5b-20261210T042934Z.key` (`mode 600`, `32` bytes). Zero keys in primary or secondary backup folders.

---

## 2. Scheduling, Alerting & Recommended Retention Policy

- **Current Scheduling State**: Backups are currently executed **manually / pre-change** (no active cron/systemd backup scheduler running yet).
- **Existing Retention Helper**: [retention-plan.py](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/retention-plan.py) (`plan_only`, `deletion_executed=False`) enforces `--days >= 7` (default `30`) and `--keep >= 2` (default `7`) on `/mnt/e/ServerBackups/Databases/Sasta-Tengo` and never deletes files automatically.
- **Recommended Production Schedule (Requires Separate Operator Approval Before Activation)**:
  1. **Daily Encrypted Backup (`02:15 UTC`)**: Capture MySQL logical dump (`--single-transaction`) + media + runtime metadata -> encrypt with `STP4GCM1` -> mirror to `/mnt/e/ServerBackups/Projects/sasta-tengo/` -> log exit status to monitoring/notification queue.
  2. **Failure Reporting**: Trigger critical alert in SHIV OS notification center / host monitor on non-zero backup exit code or `sha256sum -c` mismatch.
  3. **Retention Tiers**: Keep last **`7` daily** encrypted sets, **`4` weekly** Sunday sets (`>= 30` days), and **every pre-cutover / release snapshot** (`phase5b-*`, `cutover-*`) indefinitely until explicit operator cleanup.
  4. **Off-Host Redundancy Future Improvement (`DEFERRED — OPERATOR ACCEPTED RISK`)**: Because `WSL` (`/dev/sdd`) and `E:\` reside inside the same Windows 11 chassis while `~/.config/sasta-tengo/backup-keys/` holds `mode 600` keys locally, the operator accepts the same-host failure risk for current deployment; replicating weekly encrypted archives plus an independently escrowed key to an encrypted USB or external cold vault remains a tracked future infrastructure improvement (not `PASS`, non-blocking).
