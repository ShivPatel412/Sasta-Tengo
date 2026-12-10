# Sasta-Tengo Phase 5 Candidate Release Notes (Staged — Not Yet Deployed)

- **Proposed Version / Release Tag**: `v0.1.0-phase5-rc1` *(proposed only; tag NOT created or pushed)*
- **Candidate Branch & Baseline Commit**: `fix/phase5-audit-remediation` (from Phase 5D `c8a27e92174d94221a171d36fd3ea1739cb2bff9` + Phase 5G closure commit)
- **Live Deployed Container Status**: Production (`serveros-sasta-tengo-app-1`) currently remains on pre-Phase-5 image `sha256:785c6ae5...` (`41` DB tables) pending separate cutover approval.

---

## Key Capabilities Included in Candidate Release

- **17 Active SHIV OS Dashboard Modules (`MD-01` .. `MD-17`)**:
  - `MD-01` Master Overview, theme/widget customization, global search, and owner-scoped notification acknowledgements (`020`, `021`).
  - `MD-02` Full CRM Suite (`022`–`026`): manual contacts, sales leads & 8-column Kanban pipeline, appointment calendar/conflict guards, immutable activity timeline, reminders, CSV export/import.
  - `MD-03` Tasks (`027`): subtasks, dependencies with cycle prevention, manual/live timers, recurring rules.
  - `MD-04` & `MD-05` Project Workspace (`028`) & Experience Manager (`029`) with private lifecycle isolation.
  - `MD-06` & `MD-07` Gaming Studio (`030`) & Gaming AI V7 read-only pipeline monitor.
  - `MD-08` & `MD-09` Job Hunter (`031`) & Master Settings (`032`).
  - `MD-10`, `MD-11`, `MD-12`, `MD-15` Idea Vault (`033`), Knowledge Base (`034`), AI Model Lab (`035`, native streaming + strict SSRF allowlists), and Prompt Library (`036`).
  - `MD-13` & `MD-14` Business Hub (`037`) & Personal Roadmap (`038`).
  - `MD-16` & `MD-17` Server Control (`039`) & Automation Center (`040`) with strict secret redaction and read-only guardrails.
- **Database Migration Safety (`Phase 5D`)**:
  - Transactional/advisory-locked migration runner [migration-runner.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/lib/migration-runner.mjs) + [apply-migrations.mjs](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/apply-migrations.mjs) (`next_schema_migrations`, SHA-256 verification, `GET_LOCK`, preconditions/postconditions, safe `--recover`).
- **Backup & Recovery Tooling (`Phase 5B`)**:
  - Parameterized offline verification harness [verify-phase5b-backup.sh](file:///home/patelsastatengo/projects/sasta-db14-final/scripts/phase5/verify-phase5b-backup.sh) verifying `STP4GCM1` decryption, archive safety, and isolated MySQL 8.4 restore.

---

## Upgrade & Cutover Notes

- Production database `shiv_master_local` (`41` tables) **must** execute `node scripts/apply-migrations.mjs --baseline-pre-020 --apply --from 020 --to 040` (after fresh pre-cutover encrypted primary & `E:` backup, SHA256 verification, authenticated decryption, and isolated restore test; local `mode 600` key preserved in `mode 700` dir, with independent off-host escrow marked `DEFERRED — OPERATOR ACCEPTED RISK`).
- Start cutover with `MIGRATION_READ_ONLY=1`, verify read-only smoke acceptance, then flip `MIGRATION_READ_ONLY=0` upon explicit approval.
