#!/usr/bin/env bash
# Decrypt only into a NEW protected directory. Never touches MySQL, containers or live media.
set -euo pipefail
umask 077
if [ "${1:---plan}" != --decrypt-only ]; then echo 'PLAN: authenticate ciphertexts to new private files; no database import or live media extraction.'; exit 0; fi
archive=${2:?Archive directory}; key=${3:?Separate private key}; output=${4:?NEW private absolute output directory}
[ "${RESTORE_PREPARATION_APPROVED:-0}" = 1 ] || { echo 'Separate recovery-preparation approval required' >&2; exit 1; }
case "$output" in "$HOME"/.local/state/sasta-tengo/restores/*) ;; *) echo 'Use the dedicated private restore root' >&2; exit 1;; esac
cd "$(dirname "$0")/../.."
archive=$(realpath -e "$archive"); key=$(realpath -e "$key")
# Fixed filenames prevent a malicious checksum manifest from choosing arbitrary paths.
ARCHIVE="$archive" python3 - <<'PY'
import hashlib,os,pathlib,re
root=pathlib.Path(os.environ['ARCHIVE'])
allowed={'master.sql.gz.gcm','media.tar.gz.gcm','runtime.json.gz.gcm','source.tar.gz.gcm'}
rows=(root/'SHA256SUMS').read_text().splitlines()
if len(rows)!=len(allowed):raise SystemExit('Invalid checksum manifest')
seen=set()
for row in rows:
 match=re.fullmatch(r'([a-f0-9]{64})  ([a-z.]+)',row)
 if not match or match[2] not in allowed or match[2] in seen:raise SystemExit('Invalid checksum entry')
 path=root/match[2]
 if path.is_symlink() or not path.is_file():raise SystemExit('Invalid archive')
 seen.add(match[2]);digest=hashlib.file_digest(path.open('rb'),'sha256').hexdigest()
 if digest!=match[1]:raise SystemExit('Checksum mismatch')
PY
parent=$(dirname "$output")
mkdir -p -- "$parent"
parent=$(realpath -e "$parent")
case "$parent/" in "$HOME"/.local/state/sasta-tengo/restores/*) ;; *) echo 'Unsafe restore parent' >&2; exit 1;; esac
output="$parent/$(basename "$output")"
mkdir -m700 -- "$output"
for file in master.sql.gz media.tar.gz runtime.json.gz source.tar.gz; do
 node scripts/phase4/backup-crypto.mjs decrypt "$key" "$archive/$file.gcm" "$output/$file"
done
echo 'Authenticated private files prepared; nothing imported, extracted or switched.'
