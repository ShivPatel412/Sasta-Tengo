# PG-06B.14 Acceptance Report — PG Migration Runner & Database Setup

- **Branch**: `migration/postgresql`
- **Target Schema**: `sasta_pg05_val` (`postgres_shared` / `sasta_tengo`)
- **Production Schema Safety**: Verified `sasta` contains `0` tables and was not modified; `sasta_pg_runtime` cannot execute DDL (`42501` permission denied verified live).
- **Status**: PASS

## Converted / Integrated Files
- `lib/pg-migration-runner.mjs`: Restored and verified complete PostgreSQL migration runner supporting ordered execution (`000`–`040`, 36 scripts), SHA-256 checksum validation (`next_schema_migrations`), advisory locking (`pg_try_advisory_lock`), precondition/postcondition checks across tables/columns/indexes/constraints/triggers, dollar-quoted statement splitting, dry-run mode (`BEGIN`/`ROLLBACK`), and failure recovery.
- `scripts/postgresql/`: Restored all 36 PG-native SQL migration scripts (`000-fresh-portfolio.sql` through `040-md17-automation-center.sql`) plus `apply-migrations.mjs` CLI. Verified `36/36` SHA-256 checksums match `sasta_pg05_val.next_schema_migrations`.
- `lib/database-setup.mjs`: Converted `initializeFreshDatabase` and `createInitialAdmin` to support `DB_DIALECT=postgres` (checking `information_schema.tables`, executing `ORDERED_PG_MIGRATIONS` via `splitPgStatements`, parameterized `$1,$2,$3` insert) while keeping MySQL default behavior unchanged.
- `tests/pg-migration-runner.test.mjs` & `tests/db-postgres-migration-setup-acceptance.test.mjs`: Added unit + live acceptance coverage.

## Test Evidence
- `npm test` (MySQL default): `549` tests, `535` pass, `0` fail, `14` skipped (all 5 unit tests in `tests/pg-migration-runner.test.mjs` + `tests/database-setup.test.mjs` pass).
- `PG06B_MIGRATION_SETUP=1 node --test tests/db-postgres-migration-setup-acceptance.test.mjs`: `1/1` pass, verifying `36/36` matching migration ledger checksums, `102` tables in `sasta_pg05_val`, `0` tables in `sasta`, concurrent advisory lock exclusion, non-empty schema guard, restricted role DDL denial (`42501`), PG admin setup & duplicate guard, and `0` leftover synthetic rows.
