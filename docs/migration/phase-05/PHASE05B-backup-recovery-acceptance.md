# Phase 5B — Backup and Recovery Verification Acceptance Report

- **Date (UTC)**: `2026-12-10`
- **Repository**: `/home/patelsastatengo/projects/sasta-db14-final`
- **Branch**: `fix/phase5-audit-remediation`
- **Baseline Commit**: `00d040f6a03e2b8af3f184678822d4d9c219eb0f`
- **Verified Primary Backup**: `/home/patelsastatengo/server-recovery/sasta-tengo/phase5b-20261210T042934Z`
- **Verified Secondary Backup**: `/mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z`
- **Overall Phase 5B Status**: **PASS** (isolated restore rehearsal, archive verification, secondary copy, key separation, and cleanup complete; production untouched)

---

## 1. Task-by-Task Summary

| Task | Description | Status | Key Evidence |
| :--- | :--- | :--- | :--- |
| **1** | Inspect existing backup scripts & documentation | **PASS** | Reviewed [backup-crypto.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-crypto.mjs), [backup-create.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-create.sh), [restore-prepare.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/restore-prepare.sh), [backup-recovery.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-04/implementation/backup-recovery.md), [AUD-H-recovery-readiness.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-05/audit/AUD-H-recovery-readiness.md), [PHASE05-remediation-acceptance.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-05/PHASE05-remediation-acceptance.md), and `backup-metadata.txt`. |
| **2** | Verify all encrypted backup checksums | **PASS** | `sha256sum -c SHA256SUMS` returned `OK` for `4/4` encrypted archives. |
| **3** | Verify backup decryption without exposing private key | **PASS** | Decrypted `4/4` `STP4GCM1` AES-256-GCM archives via `backup-crypto.mjs`; all `4/4` passed `gzip -t`; key bytes never read or printed. |
| **4** | Restore database into isolated temporary environment | **PASS** | Imported `master.sql` in `2s` into isolated `--internal` Docker container (`mysql:8.4`) with no host ports bound and pre-run name collision checks. |
| **5** | Validate restored tables, schema, row counts & integrity | **PASS** | Restored `41` InnoDB tables; `CHECK TABLE` returned `OK` for `41/41`; `41 PK`, `12 UNIQUE`, `5 CHECK`, `1 FK`; `0` orphan rows across `next_sessions`, `studio_photos`, `studio_album_photos`, `studio_job_events`, and `projects.category`. |
| **6** | Restore and verify media, runtime config & source archives | **PASS** | `media.tar.gz` and `source.tar.gz` passed path traversal (`^/` or `..`) and symlink (`0`) checks; media matched `media-before.txt` (`3/3` SHA-256 `OK`); source extracted `1,277` entries including `package.json` and `lib/database-setup.mjs`; `runtime.json` inspected with all secret/config values redacted. |
| **7** | Copy encrypted backups to `/mnt/e/ServerBackups/Projects/sasta-tengo/` | **PASS** | Verified `/mnt/e` mounted (`E:\` over `9p`, `3.7T` total, `3.4T` free) and copied only encrypted `.gcm` archives + checksum/metadata text files. |
| **8** | Verify secondary backup checksums | **PASS** | `(cd /mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z && sha256sum -c SHA256SUMS)` returned `4/4 OK`. |
| **9** | Verify secure and separate recovery-key storage | **PASS** | Key directory mode `700`; key file mode `600`, `32` bytes, regular non-symlink file in `/home/patelsastatengo/.config/sasta-tengo/backup-keys/`; `0` key files in primary or secondary backup directories. |
| **10** | Clean up temporary restoration resources | **PASS** | Removed temporary extraction workspace (`WORK_DIR_REMOVED=OK`); `TEMP_CONTAINERS=0`, `TEMP_NETWORKS=0`, `TEMP_WORKDIRS=0`. |
| **11** | Generate detailed Phase 5B acceptance report | **PASS** | Documented in [PHASE05B-backup-recovery-acceptance.md](file:///home/patelsastatengo/projects/sasta-db14-final/docs/migration/phase-05/PHASE05B-backup-recovery-acceptance.md). |
| **12** | Create safe Git checkpoint (scripts + docs only) | **PASS** | Added [verify-phase5b-backup.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase5/verify-phase5b-backup.sh) and this report; verified clean `git status` with zero secrets or archives tracked. |

---

## 2. Backup Metadata & Encrypted Artifact Checksums (Tasks 1, 2, 7, 8)

Recorded `backup-metadata.txt`:
```text
created_utc=20261210T042934Z
database=shiv_master_local
source_revision=00d040f6a03e2b8af3f184678822d4d9c219eb0f
consistency=not_yet_fully_verified
production_modified=no
```

Primary (`/home/patelsastatengo/server-recovery/sasta-tengo/phase5b-20261210T042934Z`) and Secondary (`/mnt/e/ServerBackups/Projects/sasta-tengo/phase5b-20261210T042934Z`) `SHA256SUMS` verification both returned `4/4 OK`:

| File | Encrypted Size | SHA-256 | Primary | Secondary (`E:`) |
| :--- | ---: | :--- | :--- | :--- |
| `master.sql.gz.gcm` | 9,582 B | `3b2acf2db4c8516011ebd2c46ecf4d963f2c8eb1cb24e2108caf54dd52053164` | `OK` | `OK` |
| `media.tar.gz.gcm` | 205,265 B | `2cf47a705ee203bdff35e45782b5862656a6490ed7c5010736d74b2d10fb5d67` | `OK` | `OK` |
| `runtime.json.gz.gcm` | 3,724 B | `4d0d64a14161f27a7641413e12f0f31a503103b1890664e3198f5e508cbf6fbc` | `OK` | `OK` |
| `source.tar.gz.gcm` | 12,205,985 B | `06d91d0986273ca317b37182b37128838720dc0f1c16b2e74606d347c1d5ca` | `OK` | `OK` |

---

## 3. Authenticated Decryption & Key Separation (Tasks 3 & 9)

- **Cipher format**: `STP4GCM1` AES-256-GCM streaming cipher enforced by [backup-crypto.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase4/backup-crypto.mjs) (refuses symlinks via `O_NOFOLLOW` and refuses keys with group/other permissions).
- **Decrypted archive integrity (`gzip -t`)**:
  - `master.sql.gz` (`9,546` B) -> `OK` (decompressed to `master.sql`, MySQL dump `10.13 Distrib 8.4.13`, `Database: shiv_master_local`, `0` `DEFINER=` clauses)
  - `media.tar.gz` (`205,229` B) -> `OK`
  - `runtime.json.gz` (`3,688` B) -> `OK`
  - `source.tar.gz` (`12,205,949` B) -> `OK`
- **Recovery key storage**:
  - Directory: `/home/patelsastatengo/.config/sasta-tengo/backup-keys` (`mode=700`, `owner=patelsastatengo:patelsastatengo`)
  - Key file: `/home/patelsastatengo/.config/sasta-tengo/backup-keys/phase5b-20261210T042934Z.key` (`mode=600`, `owner=patelsastatengo:patelsastatengo`, `bytes=32`, regular non-symlink file)
  - Primary backup dir key count: `0`
  - Secondary backup dir key / plaintext artifact count: `0`
  - Private key material was never read into terminal output, logs, reports, or Git.

---

## 4. Isolated Database Restoration & Schema/Data Validation (Tasks 4 & 5)

- **Isolation controls**: Unique timestamped container (`p5b-mysql-...`) running `mysql:8.4` on an `--internal` Docker network (`p5b-net-...`) with no host port mapping and pre-creation collision checks. Automated in [verify-phase5b-backup.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase5/verify-phase5b-backup.sh).
- **Import & engine verification**:
  - `SQL_IMPORT=OK` (`RESTORE_IMPORT_SECONDS=2`)
  - Restored tables: `41` (`ENGINE=InnoDB` on `41/41`)
  - `CHECK TABLE` status: `41/41` `OK`
  - `information_schema.TABLE_CONSTRAINTS`: `41` `PRIMARY KEY`, `12` `UNIQUE`, `5` `CHECK`, `1` `FOREIGN KEY`
- **Restored non-empty table row counts**:
  - `studio_photos`: `8`
  - `experience`: `3`
  - `projects`: `3` (`is_featured=1` count: `0`)
  - `project_types`: `3`
  - `project_automation_drafts`: `3`
  - `next_rate_limits`: `2`
  - `next_booking_mutex`: `1` (`min_id=1`)
  - `next_dashboard_preferences`: `1`
  - `next_sessions`: `1`
  - `studio_drafts`: `1`
  - `users`: `1`
  - Remaining `30` tables restored with valid schemas and `0` rows (`appointments`, `contacts`, `education`, `next_automation_executions`, `next_backend_health_history`, `next_control_snapshot`, `next_lead_conversations`, `next_mail_dedup`, `next_mail_delivery_state`, `next_mail_outbox`, `next_notification_preferences`, `next_rsvps`, `next_system_notifications`, `next_v7_framing_assets`, `next_v7_framing_candidates`, `next_v7_framing_dossiers`, `next_v7_framing_events`, `next_v7_framing_heads`, `next_v7_source_requests`, `next_workflow_runs`, `next_workspace_tasks`, `services`, `shiv_whatsapp_leads`, `shiv_whatsapp_message_claims`, `studio_album_photos`, `studio_albums`, `studio_job_events`, `studio_jobs`, `studio_post_history`, `studio_settings`).
- **Referential integrity checks**:
  - `orphan_sessions` (`next_sessions` -> `users`): `0`
  - `orphan_studio_photos` (`studio_photos` -> `users`): `0`
  - `orphan_studio_album_photos` (`studio_album_photos` -> `studio_albums`): `0`
  - `orphan_studio_job_events` (`studio_job_events` -> `studio_jobs`): `0`
  - `orphan_project_categories` (`projects.category` -> `project_types.category`): `0`

---

## 5. Media, Runtime Configuration & Source Archive Verification (Task 6)

- **`media.tar.gz`**:
  - Zero absolute paths or `..` traversal components (`MEDIA_TAR_PATHS=SAFE`); `MEDIA_SYMLINKS=0`.
  - `media-before.txt` matched `media-after.txt` identically (`3` files under `./projects/`).
  - Extracted media verified `3/3 OK` against `media-before.txt`:
    - `./projects/01509b663b3c29178a199e99b654c0ca15d35b9da0b66a1536af9759e7f01669.jpg: OK`
    - `./projects/1593f8eecb10fcd6efeca05f15ebba940c414ac740dc3cca050d67bf24e086e7.png: OK`
    - `./projects/cd256383dc8bbe2584814c3b8a60754c1f2d3c136f1e565f9f13261bdd21cf09.jpg: OK`
- **`source.tar.gz`**:
  - `1,277` entries; zero traversal/absolute paths (`SOURCE_TAR_PATHS=SAFE`); `SOURCE_SYMLINKS=0`.
  - Extracted cleanly; verified presence of `package.json` (`shivpatel-portfolio` `0.1.0`), `lib/database-setup.mjs`, `Dockerfile`, `compose.yaml`, `app/`, `components/`, `control-room/`, and `docs/`.
- **`runtime.json.gz`** (redacted inspection only):
  - Container: `/serveros-sasta-tengo-app-1` (`Image: serveros-sasta-tengo-app`, `StateStatus: running`, `RestartPolicy: unless-stopped`, `MemoryLimitBytes: 2147483648`, `ExposedPorts: ["3000/tcp"]`).
  - Networks: `sasta-db-net`, `serveros-sasta-tengo_frontend`.
  - Bind mount: `/home/patelsastatengo/server-data/sasta-tengo/media -> /app/media` (`RW: true`).
  - `29` environment entries verified present (`NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, `NEXT_TELEMETRY_DISABLED=1`, plus `25` application/DB/security keys redacted by length only).

---

## 6. Cleanup & Production Protection Evidence (Task 10)

- End-to-end verification run of `./scripts/phase5/verify-phase5b-backup.sh --verify` exited `0` (`PHASE5B_VERIFY=PASS`) and removed its temporary workspace, container, and internal network automatically:
  - `TEMP_CONTAINERS=0` (`docker ps -a --format '{{.Names}}' | grep '^p5b-'`)
  - `TEMP_NETWORKS=0` (`docker network ls --format '{{.Name}}' | grep '^p5b-'`)
  - `TEMP_WORKDIRS=0`
- Production containers verified continuously running and unmodified (`docker ps`):
  - `shiv-master-mysql`: `Up 4 days`
  - `serveros-sasta-tengo-app-1`: `Up 23 hours (healthy)`
  - `postgres_shared`: `Up 4 days (healthy)`
  - `n8n`: `Up 4 days`
  - `traefik`: `Up 4 days`

---

## 7. Known Limitations & Remaining Operational Considerations

1. **Same-host secondary storage**: `/mnt/e` (`E:\`, `3.7T`) is a separate Windows-side volume mounted via WSL2 `9p`, protecting against WSL2 `.vhdx` corruption/deletion, and holds no decryption key. True off-site / offline air-gapped retention (external drive or remote encrypted vault + separate printed/vaulted key) remains an operator action outside WSL2.
2. **Pre-Phase-5 production schema snapshot**: The verified live snapshot (`shiv_master_local`) reflects the current deployed pre-Phase-5 production database (`41` tables). Applying Phase 5 additive migrations (`022`–`040`) during a future deployment window remains subject to separate deployment approval (migrations `000`–`040` were already verified in isolated Phase 5 remediation acceptance).
3. **Full live container boot against restored DB**: Application boot using redacted production secrets was intentionally skipped to avoid exposing or reusing production credentials; schema, constraints, row integrity, media hashes, source snapshot, and container runtime topology were all directly verified.
4. **No remote push / no deploy**: Changes are committed locally only; remote push and production deployment remain separate manual approvals.
