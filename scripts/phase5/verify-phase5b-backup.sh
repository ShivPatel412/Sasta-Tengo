#!/usr/bin/env bash
# Phase 5B isolated backup & recovery verification script.
# Never modifies production containers, production databases, live media, or keys.
set -euo pipefail
umask 077

if [ "${1:---plan}" != "--verify" ]; then
  echo "PLAN: verify checksums, key separation, STP4GCM1 decryption, tar/media/source/runtime archives, and isolated MySQL 8.4 restore+CHECK TABLE, then clean up temporary resources."
  exit 0
fi

ARCHIVE_DIR=${2:?Usage: $0 --verify <backup_dir> <key_file>}
KEY_FILE=${3:?Usage: $0 --verify <backup_dir> <key_file>}

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_ROOT"

ARCHIVE_DIR="$(realpath -e "$ARCHIVE_DIR")"
KEY_FILE="$(realpath -e "$KEY_FILE")"

case "$KEY_FILE" in
  "$ARCHIVE_DIR"/*)
    echo "FAIL: Decryption key must not be stored inside the backup directory" >&2
    exit 1
    ;;
esac

if [ -L "$KEY_FILE" ] || [ ! -f "$KEY_FILE" ]; then
  echo "FAIL: Key path must be a regular non-symlink file" >&2
  exit 1
fi

KEY_MODE="$(stat -c '%a' "$KEY_FILE")"
KEY_SIZE="$(stat -c '%s' "$KEY_FILE")"
if [ "$KEY_MODE" != "600" ] || [ "$KEY_SIZE" -ne 32 ]; then
  echo "FAIL: Key permissions ($KEY_MODE) must be 600 and size ($KEY_SIZE) must be 32 bytes" >&2
  exit 1
fi
echo "KEY_CHECK=OK mode=$KEY_MODE bytes=$KEY_SIZE"

# Validate strict allowlisted SHA256SUMS entries before reading ciphertexts.
ARCHIVE="$ARCHIVE_DIR" python3 - <<'PY'
import hashlib, os, pathlib, re

root = pathlib.Path(os.environ["ARCHIVE"])
allowed = {
    "master.sql.gz.gcm",
    "media.tar.gz.gcm",
    "runtime.json.gz.gcm",
    "source.tar.gz.gcm",
}
rows = (root / "SHA256SUMS").read_text().splitlines()
if len(rows) != len(allowed):
    raise SystemExit("FAIL: Invalid SHA256SUMS row count")

seen = set()
for row in rows:
    match = re.fullmatch(r"([a-f0-9]{64})  ([a-z.]+)", row)
    if not match or match[2] not in allowed or match[2] in seen:
        raise SystemExit(f"FAIL: Invalid SHA256SUMS entry: {row}")
    path = root / match[2]
    if path.is_symlink() or not path.is_file():
        raise SystemExit(f"FAIL: Invalid backup artifact: {path}")
    seen.add(match[2])
    digest = hashlib.file_digest(path.open("rb"), "sha256").hexdigest()
    if digest != match[1]:
        raise SystemExit(f"FAIL: Checksum mismatch for {match[2]}")
print("CHECKSUMS=OK (4/4)")
PY

STATE_ROOT="$HOME/.local/state/sasta-tengo/recovery"
mkdir -p -m 700 "$STATE_ROOT"
WORK_DIR="$(mktemp -d -p "$STATE_ROOT" phase5b-verify.XXXXXX)"
chmod 700 "$WORK_DIR"

RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)-$$"
NET="p5b-net-${RUN_ID}"
CTR="p5b-mysql-${RUN_ID}"
DB="shiv_restore_test"

cleanup() {
  docker rm -f "$CTR" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR" >/dev/null 2>&1 || true
}
trap cleanup EXIT

for base in master.sql.gz media.tar.gz runtime.json.gz source.tar.gz; do
  node "$REPO_ROOT/scripts/phase4/backup-crypto.mjs" decrypt "$KEY_FILE" "$ARCHIVE_DIR/${base}.gcm" "$WORK_DIR/${base}"
  gzip -t "$WORK_DIR/${base}"
done
echo "DECRYPT_AND_GZIP=OK (4/4)"

gzip -dc "$WORK_DIR/master.sql.gz" > "$WORK_DIR/master.sql"
chmod 600 "$WORK_DIR/master.sql"
if grep -qE 'DEFINER=|/\*![0-9]+ DEFINER' "$WORK_DIR/master.sql"; then
  echo "FAIL: Unsafe DEFINER clause found in SQL dump" >&2
  exit 1
fi
echo "SQL_SAFETY=OK (no DEFINER)"

for tar_name in media.tar.gz source.tar.gz; do
  if tar -tzf "$WORK_DIR/$tar_name" | grep -qE '^/|(^|/)\.\.(/|$)'; then
    echo "FAIL: Unsafe path detected in $tar_name" >&2
    exit 1
  fi
  if [ "$(tar -tvzf "$WORK_DIR/$tar_name" | awk '/^l/{c++} END{print c+0}')" -ne 0 ]; then
    echo "FAIL: Symlink entry detected in $tar_name" >&2
    exit 1
  fi
done

mkdir -p -m 700 "$WORK_DIR/media" "$WORK_DIR/source"
tar --no-same-owner --no-same-permissions -xzf "$WORK_DIR/media.tar.gz" -C "$WORK_DIR/media"
(cd "$WORK_DIR/media" && sha256sum -c "$ARCHIVE_DIR/media-before.txt")
tar --no-same-owner --no-same-permissions -xzf "$WORK_DIR/source.tar.gz" -C "$WORK_DIR/source"
test -f "$WORK_DIR/source/package.json" && test -f "$WORK_DIR/source/lib/database-setup.mjs"
echo "MEDIA_AND_SOURCE=OK"

gzip -dc "$WORK_DIR/runtime.json.gz" > "$WORK_DIR/runtime.json"
chmod 600 "$WORK_DIR/runtime.json"
node -e '
const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const c = Array.isArray(raw) ? raw[0] : raw;
const envCount = (c.Config && Array.isArray(c.Config.Env)) ? c.Config.Env.length : 0;
console.log(`RUNTIME_CONFIG=OK container=${c.Name} image=${c.Config && c.Config.Image} env_keys=${envCount}`);
' "$WORK_DIR/runtime.json"

if docker ps -a --format '{{.Names}}' | grep -qx "$CTR"; then
  echo "FAIL: Collision on temporary container name $CTR" >&2
  exit 1
fi
if docker network ls --format '{{.Name}}' | grep -qx "$NET"; then
  echo "FAIL: Collision on temporary network name $NET" >&2
  exit 1
fi

docker network create --internal "$NET" >/dev/null
docker run -d --name "$CTR" --network "$NET" \
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes \
  -e MYSQL_DATABASE="$DB" \
  mysql:8.4 >/dev/null

READY=0
for _ in $(seq 1 45); do
  if docker exec "$CTR" mysqladmin ping -h 127.0.0.1 --silent >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
test "$READY" -eq 1 || { echo "FAIL: Isolated MySQL container did not become ready" >&2; exit 1; }

docker exec -i "$CTR" mysql -u root "$DB" < "$WORK_DIR/master.sql"
TABLES="$(docker exec "$CTR" mysql -N -B -u root "$DB" -e "SHOW TABLES;" | tr -d '\r')"
TABLE_COUNT="$(printf '%s\n' "$TABLES" | grep -c .)"
while IFS= read -r tbl; do
  [ -z "$tbl" ] && continue
  OUT="$(docker exec "$CTR" mysql -N -B -u root "$DB" -e "CHECK TABLE \`$tbl\`;" | tr -d '\r')"
  if ! printf '%s\n' "$OUT" | grep -qE '[[:space:]]status[[:space:]]OK$'; then
    echo "FAIL: CHECK TABLE failed on $tbl: $OUT" >&2
    exit 1
  fi
done <<< "$TABLES"

ORPHAN_SESSIONS="$(docker exec "$CTR" mysql -N -B -u root "$DB" -e "SELECT COUNT(*) FROM next_sessions s LEFT JOIN users u ON u.id = s.user_id WHERE u.id IS NULL;" | tr -d '\r')"
ORPHAN_PHOTOS="$(docker exec "$CTR" mysql -N -B -u root "$DB" -e "SELECT COUNT(*) FROM studio_photos sp LEFT JOIN users u ON u.id = sp.owner_id WHERE u.id IS NULL;" | tr -d '\r')"
MUTEX_CNT="$(docker exec "$CTR" mysql -N -B -u root "$DB" -e "SELECT COUNT(*) FROM next_booking_mutex;" | tr -d '\r')"
echo "DB_RESTORE=OK tables=$TABLE_COUNT orphan_sessions=$ORPHAN_SESSIONS orphan_photos=$ORPHAN_PHOTOS mutex_rows=$MUTEX_CNT"
echo "PHASE5B_VERIFY=PASS"
