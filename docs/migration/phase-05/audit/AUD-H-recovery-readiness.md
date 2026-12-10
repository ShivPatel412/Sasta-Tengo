# AUD-H Backup and rollback readiness

Reviewed tracked backup format and recovery procedure documentation plus the
Server Control recovery metadata contract. Current independent backup
restoration remains missing. The audit did not access backup contents or
run restoration. Production remains NO-GO.

Rehearsal plan after separate authorization: obtain a consistent paired
database/media snapshot with its manifest, ciphertext checksums and separately
held key. Authenticate decryption into a protected temporary directory.
Review SQL routines/definers and media paths before importing/extracting into
new internal-only MySQL and isolated temporary storage. Validate counts,
relationships, media hashes and restored candidate startup with integrations
disabled. Record elapsed time and verify independent access to the key.
Compare exact production DDL before approving migrations. Preserve the
previous image/config and accepted writes before testing application rollback.
Leave additive tables intact on image-only rollback. Reconcile accepted writes
before considering a data restoration.
