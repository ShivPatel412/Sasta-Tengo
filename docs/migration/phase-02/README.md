# Phase 2 • Studio database backup and reconciliation

This checkpoint covers the verified Studio backup and a staging-only project import rehearsal. Full acceptance is blocked on the original database and storage exports.

| Stage | Result |
|---|---|
| ST-04 Sources | Studio tables inventoried and public project IDs confirmed. Original MariaDB and ancillary stores remain pending a verified export or scoped read-only access. |
| ST-05 Backups | Local database, media and runtime/configuration backups saved encrypted on E:. Checksums, database restore and media comparison verified. Original source export remains blocked. |
| ST-06 Schema | Complete local table, column, index and constraint inventory captured. Original schema and authoritative private record comparison pending. |
| ST-07 Reconciliation | Transactional staging-only insert script rehearses the three missing public projects and the proposed 7→1 ID mapping. A production merge requires source data and owner review of divergent records. |
| ST-08 Acceptance | 13 isolated checks passed, including login, logout, rollback and persistence. No production data changed. Production remains in migration read-only mode. |

- [Source and record reconciliation](reconciliation.md)
- [Local schema comparison baseline](local-schema.md)
- [Backups, production migration and rollback](backup-and-cutover.md)
- [Staging SQL results and record counts](staging-results.txt)
- [Backup script](backup-local.sh), [restore and acceptance script](restore-staging.sh), [staging SQL generator](reconcile-projects.py), [synthetic authentication test](test-stage-session.mjs)

The next input is a protected original MariaDB dump and media export, or a successful Windows administrator read-only mount of the E: archive so its Sasta-Tengo backup contents can be located. Archive contents and recovery coverage remain unknown.
