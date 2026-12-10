#!/usr/bin/env bash
# Prepared only. No scheduling, rotation deletion or production restore.
set -euo pipefail
umask 077
if [ "${1:---plan}" != --execute ]; then
 echo 'PLAN: encrypted master SQL, persistent media, effective app config and source checkpoint; no operation executed.'
 exit 0
fi
[ "${BACKUP_APPROVED:-0}" = 1 ] || { echo 'Separate backup execution approval required' >&2; exit 1; }
[ "${BACKUP_CONSISTENCY_ACK:-0}" = 1 ] || { echo 'Establish an approved paired SQL/media consistency boundary first' >&2; exit 1; }
key=${BACKUP_KEY_FILE:?Set an existing private raw 32-byte key file}
base=$(realpath -m "${BACKUP_ROOT:-/mnt/e/ServerBackups/Databases/Sasta-Tengo/phase-04}")
case "$base/" in /mnt/e/ServerBackups/Databases/Sasta-Tengo/*) ;; *) echo 'Unapproved destination' >&2; exit 1;; esac
key=$(realpath -e "$key")
case "$key" in /mnt/e/ServerBackups/Databases/Sasta-Tengo/*) echo 'Keep keys separately from archives' >&2; exit 1;; esac
cd "$(dirname "$0")/../.."
revision=$(git rev-parse HEAD)
run=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p -- "$base"
out="$base/$run"
mkdir -m700 -- "$out"
encrypt(){ node scripts/phase4/backup-crypto.mjs encrypt "$key" "$out/$1"; }
docker exec shiv-master-mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump -uroot --single-transaction --quick --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF --routines --events --triggers --hex-blob shiv_master_local' | gzip -c | encrypt master.sql.gz.gcm
tar --acls --xattrs -C /home/patelsastatengo/server-data/sasta-tengo/media -cf - . | gzip -c | encrypt media.tar.gz.gcm
docker inspect serveros-sasta-tengo-app-1 | gzip -c | encrypt runtime.json.gz.gcm
git archive HEAD | gzip -c | encrypt source.tar.gz.gcm
(cd "$out"; sha256sum master.sql.gz.gcm media.tar.gz.gcm runtime.json.gz.gcm source.tar.gz.gcm > SHA256SUMS)
OUT="$out" REVISION="$revision" python3 - <<'PY'
import json,os,pathlib,datetime
p=pathlib.Path(os.environ['OUT'])
manifest={'format':'STP4GCM1','source_revision':os.environ['REVISION'],'created_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'database':'shiv_master_local','consistency':'operator_acknowledged_not_independently_verified','artifacts':['master.sql.gz.gcm','media.tar.gz.gcm','runtime.json.gz.gcm','source.tar.gz.gcm'],'retention':'plan_only_no_deletion'}
with (p/'manifest.json').open('x') as f:json.dump(manifest,f,indent=2)
PY
echo 'Backup capture prepared. Independent authentication/restore acceptance is still required.'
