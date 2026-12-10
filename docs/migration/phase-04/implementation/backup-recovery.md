# BE-11 — Implemented; Pending independent verification
Reuses existing E: destination, master-container dump credentials and persistent media source. Old backups/formats/scripts remain untouched.
Prepared scripts/phase4:
- backup-create.sh: defaults to plan; --execute additionally requires BACKUP_APPROVED=1 and BACKUP_CONSISTENCY_ACK=1. Captures encrypted SQL/media/runtime/source into a new timestamp directory, hashes ciphertext and writes manifest. No pruning or scheduler.
- backup-crypto.mjs: streaming AES-256-GCM, authenticated version header, random nonce, separate raw 32-byte private key (no symlink, no group/world access). Existing outputs are never overwritten. Decryption publishes plaintext only after authentication; never pipe unverified decrypt output into MySQL.
- restore-prepare.sh: defaults to plan. Explicit --decrypt-only and RESTORE_PREPARATION_APPROVED=1 authenticate fixed artifact names/checksums into a NEW private ~/.local/state/sasta-tengo/restores/<name> directory. It does not import SQL, extract media or touch containers.
- retention-plan.py: lists candidates after at least 7 days/2 sets (defaults 30 days/7 sets). Does not delete anything. A manifest is not evidence of successful restoration; separate restore verification and deletion approval remain mandatory.

Required protected configuration: BACKUP_ROOT (under approved E: tree), BACKUP_KEY_FILE (separate private raw 32-byte key), execution/consistency approvals. Existing AES-CBC historical files require their original recovery tools/key; new STP4GCM1 codec does not reinterpret them.
No key generated, backup executed, file deleted, archive decrypted, checksum verification or restoration executed during this task.

## Later independent recovery procedure
1. Prove snapshot consistency and independent key escrow. Compare source/current records and accepted writes; this task did not freeze production writers.
2. Authenticate/decrypt into a new protected local directory. Review SQL DEFINER/routines/events before any import; do not import historical production data by default.
3. Independently inspect tar paths, reject absolute/traversal/symlink/hardlink entries and extract only to a new isolated staging media root.
4. Start an approved isolated MySQL container with internal networking/no host port and a fresh synthetic schema. Import only after explicit isolated-restore authorization. Never point recovery at shiv-master-mysql or n8n PostgreSQL.
5. Check relationships/checksums/counts and run independent application acceptance with mail/publishing off. Recovery scripts intentionally stop before this write boundary.
6. Traffic/image/config rollback requires separate production approval. Keep existing volumes/media, do not run down -v, and reconcile post-backup writes. No zero-data-loss/RTO claim.
Limits: Windows/WSL-consistent media snapshot, binlogs/PITR, ServerOS secrets export and off-host key escrow still need operator procedures. Backup capture alone does not establish these.
