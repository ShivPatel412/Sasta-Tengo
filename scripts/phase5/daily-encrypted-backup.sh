#!/usr/bin/env bash
# Automated encrypted daily backup runner for Sasta-Tengo.
# Writes primary encrypted set, mirrors to E: secondary storage, verifies SHA256SUMS
# and STP4GCM1 decryption+gzip integrity, and appends structured JSON log lines.
set -euo pipefail
umask 077

if [ "${1:---plan}" != "--run" ]; then
  echo "PLAN: acquire flock lock, dump MySQL + media + redacted container config, encrypt with STP4GCM1, copy to E:, verify checksums + decryption, and log outcome without exposing secrets."
  exit 0
fi

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BACKUP_ID="${BACKUP_ID:-daily-$(date -u +%Y%m%dT%H%M%SZ)}"
MYSQL_CONTAINER="${BACKUP_MYSQL_CONTAINER:-shiv-master-mysql}"
DB_NAME="${BACKUP_DB_NAME:-shiv_master_local}"
DB_USER="${BACKUP_DB_USER:-root}"
APP_CONTAINER="${BACKUP_APP_CONTAINER:-serveros-sasta-tengo-app-1}"
MEDIA_DIR="${BACKUP_MEDIA_DIR:-/home/patelsastatengo/server-data/sasta-tengo/media}"
PRIMARY_ROOT="${BACKUP_PRIMARY_ROOT:-$HOME/server-recovery/sasta-tengo}"
SECONDARY_ROOT="${BACKUP_SECONDARY_ROOT:-/mnt/e/ServerBackups/Projects/sasta-tengo}"
KEY_DIR="${BACKUP_KEY_DIR:-$HOME/.config/sasta-tengo/backup-keys}"
LOG_FILE="${BACKUP_LOG_FILE:-$HOME/.local/state/sasta-tengo/backup-logs/daily-backup.jsonl}"
LOCK_FILE="${BACKUP_LOCK_FILE:-$HOME/.local/state/sasta-tengo/backup-logs/daily-backup.lock}"

mkdir -p -m 700 "$(dirname "$LOG_FILE")" "$KEY_DIR" "$PRIMARY_ROOT"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another backup run holds lock $LOCK_FILE" >&2
  exit 1
fi

log_event() {
  local status="$1" detail="$2"
  TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  STATUS="$status" DETAIL="$detail" BID="$BACKUP_ID" PRI="$PRIMARY_DIR" SEC="$SECONDARY_DIR" TS="$TS" \
  python3 - "$LOG_FILE" <<'PY'
import json, os, sys
entry = {
  "timestamp_utc": os.environ["TS"],
  "backup_id": os.environ["BID"],
  "status": os.environ["STATUS"],
  "primary_dir": os.environ["PRI"],
  "secondary_dir": os.environ["SEC"],
  "detail": os.environ["DETAIL"]
}
with open(sys.argv[1], "a", encoding="utf-8") as fh:
    fh.write(json.dumps(entry) + "\n")
PY
}

PRIMARY_DIR="${PRIMARY_ROOT}/${BACKUP_ID}"
SECONDARY_DIR="${SECONDARY_ROOT}/${BACKUP_ID}"
KEY_FILE="${KEY_DIR}/${BACKUP_ID}.key"
STAGE="$(mktemp -d)"

cleanup() {
  rm -rf "$STAGE" >/dev/null 2>&1 || true
}
trap cleanup EXIT

on_error() {
  log_event "FAIL" "Backup failed before verification completed" || true
}
trap on_error ERR

test -d "$MEDIA_DIR"
mkdir -p -m 700 "$PRIMARY_DIR" "$SECONDARY_DIR"

if [ ! -f "$KEY_FILE" ]; then
  openssl rand 32 > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
fi

# 1. Database dump -> gzip -> STP4GCM1
docker exec -e MYSQL_PWD="${BACKUP_DB_PASSWORD:-}" "$MYSQL_CONTAINER" \
  mysqldump -u "$DB_USER" --single-transaction --routines --triggers --no-tablespaces "$DB_NAME" \
  | gzip -9 > "$STAGE/master.sql.gz"
node "$REPO_ROOT/scripts/phase4/backup-crypto.mjs" encrypt "$KEY_FILE" "$PRIMARY_DIR/master.sql.gz.gcm" < "$STAGE/master.sql.gz"

# 2. Media archive + pre/after hashes -> STP4GCM1
(cd "$MEDIA_DIR" && find . -type f | sort | xargs -r sha256sum) > "$PRIMARY_DIR/media-before.txt"
tar --no-same-owner --no-same-permissions -czf "$STAGE/media.tar.gz" -C "$MEDIA_DIR" .
node "$REPO_ROOT/scripts/phase4/backup-crypto.mjs" encrypt "$KEY_FILE" "$PRIMARY_DIR/media.tar.gz.gcm" < "$STAGE/media.tar.gz"
(cd "$MEDIA_DIR" && find . -type f | sort | xargs -r sha256sum) > "$PRIMARY_DIR/media-after.txt"
cmp -s "$PRIMARY_DIR/media-before.txt" "$PRIMARY_DIR/media-after.txt"

# 3. Redacted container runtime metadata -> gzip -> STP4GCM1
docker inspect "$APP_CONTAINER" | node -e '
const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(0, "utf8"))[0];
if (raw?.Config?.Env) {
  raw.Config.Env = raw.Config.Env.map(x => {
    const idx = x.indexOf("=");
    const k = idx >= 0 ? x.slice(0, idx) : x;
    return ["NODE_ENV","PORT","HOSTNAME","NEXT_TELEMETRY_DISABLED"].includes(k) ? x : `${k}=[REDACTED]`;
  });
}
process.stdout.write(JSON.stringify([raw], null, 2));
' | gzip -9 > "$STAGE/runtime.json.gz"
node "$REPO_ROOT/scripts/phase4/backup-crypto.mjs" encrypt "$KEY_FILE" "$PRIMARY_DIR/runtime.json.gz.gcm" < "$STAGE/runtime.json.gz"

cat > "$PRIMARY_DIR/backup-metadata.txt" <<EOF
created_utc=$(date -u +%Y%m%dT%H%M%SZ)
database=$DB_NAME
mysql_container=$MYSQL_CONTAINER
app_container=$APP_CONTAINER
key_file=$KEY_FILE
EOF

(cd "$PRIMARY_DIR" && sha256sum master.sql.gz.gcm media.tar.gz.gcm runtime.json.gz.gcm > SHA256SUMS)

# 4. Copy ONLY encrypted artifacts + checksum/metadata to secondary E: storage
cp -p "$PRIMARY_DIR/SHA256SUMS" "$PRIMARY_DIR/backup-metadata.txt" \
  "$PRIMARY_DIR/media-before.txt" "$PRIMARY_DIR/media-after.txt" \
  "$PRIMARY_DIR/master.sql.gz.gcm" "$PRIMARY_DIR/media.tar.gz.gcm" "$PRIMARY_DIR/runtime.json.gz.gcm" \
  "$SECONDARY_DIR/"

# 5. Mandatory SHA256 + authenticated decrypt + gzip verification on primary AND secondary
(cd "$PRIMARY_DIR" && sha256sum -c SHA256SUMS >/dev/null)
(cd "$SECONDARY_DIR" && sha256sum -c SHA256SUMS >/dev/null)

for base in master.sql.gz media.tar.gz runtime.json.gz; do
  node "$REPO_ROOT/scripts/phase4/backup-crypto.mjs" decrypt "$KEY_FILE" "$SECONDARY_DIR/${base}.gcm" "$STAGE/verify-${base}"
  gzip -t "$STAGE/verify-${base}"
done

log_event "PASS" "Primary & E: checksums, STP4GCM1 decrypt, and gzip verification succeeded"
echo "DAILY_BACKUP_PASS id=$BACKUP_ID primary=$PRIMARY_DIR secondary=$SECONDARY_DIR"
