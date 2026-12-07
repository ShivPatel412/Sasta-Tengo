# ST-05 and ST-08 • Verified backup and approval gate

## Studio backup

The backup directory on E: is /mnt/e/ServerBackups/Databases/Sasta-Tengo/phase-02/20261207T164330Z contains the encrypted MySQL dump, media archive, effective Docker runtime configuration and tracked Compose recipe. SHA256SUMS passed for all four files after transfer. Decryption and decompression were validated. The recovery key remains in a separate private location on Shiv and was never copied to E or Git. Arrange independent secure key escrow before relying on this backup for host-loss recovery.

The dump uses an InnoDB transaction with no table locks and includes triggers, routines and events. The encrypted Docker configuration includes runtime secrets and therefore requires the same restricted handling as the database. It covers effective runtime and checked-in Compose. The operator-owned ServerOS recipe and encrypted secrets store were unavailable. The original production database and separate object stores were not exported. The old unmounted WSL archive is not a verified source backup.

## Production migration after explicit approval

1. Obtain the authoritative original database dump, historical project/storage exports and credentials only through approved private channels. Identify all active writers on both origins and prove source consistency.
2. Save fresh encrypted source and target snapshots, binlog or transaction positions as applicable, config and storage. Record checksums, verify key escrow and restore both into isolated databases. Confirm compatibility across MariaDB/MySQL variants, audit routines and DEFINER clauses, and record full table/row checks.
3. Run the reviewed dry run and mapping in isolation. Compare all row counts and relationship checks, validate media byte hashes, test synthetic login and writes, and disable worker dispatch and delivery. Require approval for every unresolved divergence.
4. Freeze authorized writers during the change window, including any active Worker write path. Keep Studio read-only. Recheck snapshot fingerprints, apply only approved insert/merge statements transactionally, and verify the result while access stays read-only. The staging SQL in this audit is provisional and restricted to st_phase02.
5. If precommit validation fails, roll back the transaction. After commit, use the approved inverse mapping while writers remain frozen, or restore the paired DB/media snapshot to a fresh target and verify it before switching. If writes have resumed, preserve and reconcile them before restoring. Reverting the application image cannot recover database writes.
6. Confirm Studio health and repeat acceptance before separate write-enablement approval. Leave Vercel connected and do not change DNS during the database operation.

The available local backup and public-data rehearsal do not authorize production reconciliation. The original-source export and all-table comparison remain acceptance blockers.
