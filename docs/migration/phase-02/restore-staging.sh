#!/usr/bin/env bash
set -euo pipefail
umask 077
backup=${1:?Use the verified backup directory}
key=${2:?Use the private key file}
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
db="st-phase02-db-$$"
vol="$db-data"
app="$db-app"
password=$(openssl rand -hex 24)
app_password=$(openssl rand -hex 24)
cleanup() {
  docker rm -f "$app" "$db" >/dev/null 2>&1 || :
  docker volume rm "$vol" >/dev/null 2>&1 || :
  rm -rf -- "$tmp"
  if docker container inspect "$app" >/dev/null 2>&1 || docker container inspect "$db" >/dev/null 2>&1 || docker volume inspect "$vol" >/dev/null 2>&1; then
    echo 'FAIL isolated cleanup'; exit 1
  fi
  echo 'PASS isolated cleanup'
}
trap cleanup EXIT
decode() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$key" -in "$backup/$1" | gzip -dc; }
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB "$@"; }
app_sql() { docker exec -i -e MYSQL_PWD="$app_password" "$db" mysql -ustage_app -NB st_phase02 "$@"; }
wait_db() {
  for _ in $(seq 1 45); do if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1; then return; fi; sleep 1; done
  echo 'MySQL did not start' >&2; return 1
}
start_db() {
  docker run -d --pull=never --name "$db" --network none --memory 768m --cpus 1 --pids-limit 160     -v "$vol:/var/lib/mysql" -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=st_phase02 mysql:8.4 >/dev/null
  wait_db
}
(cd "$backup"; sha256sum --quiet -c SHA256SUMS)
echo 'PASS backup-drive SHA-256'
mkdir "$tmp/media"
decode media.tar.gz.enc | tar --no-same-owner -xf - -C "$tmp/media"
diff -qr "$tmp/media" "$HOME/server-data/sasta-tengo/media" >/dev/null
decode studio-runtime.json.gz.enc | python3 -c 'import sys,json;x=json.load(sys.stdin)[0];assert "MIGRATION_READ_ONLY=1" in x["Config"]["Env"]'
decode repository-compose.yaml.gz.enc | grep -c 'MIGRATION_READ_ONLY' | grep -qx 1
echo 'PASS media byte comparison and configuration decoding'
docker volume create "$vol" >/dev/null
start_db
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$db")" = none
test "$(sql -e 'SELECT DATABASE()' st_phase02)" = st_phase02
echo 'PASS isolated connectivity'
decode local.sql.gz.enc | sql st_phase02
test "$(sql st_phase02 -e 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type="BASE TABLE"')" = 35
test "$(sql st_phase02 -e 'SELECT COUNT(*) FROM projects')" = 3
sql st_phase02 -e 'CHECK TABLE projects, users, next_sessions, next_mail_outbox' | awk -F '\t' '$NF=="OK"{n++}END{exit n!=4}'
echo 'PASS database restore and table checks'
for name in $(sql st_phase02 -e 'SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY table_name'); do
  printf 'RECORDS %s %s\n' "$name" "$(sql st_phase02 -e "SELECT COUNT(*) FROM \`$name\`")"
done
sql st_phase02 <<SQL
CREATE USER stage_app@localhost IDENTIFIED BY '$app_password';
CREATE USER stage_app@'127.0.0.1' IDENTIFIED BY '$app_password';
GRANT SELECT,INSERT,UPDATE,DELETE ON st_phase02.* TO stage_app@localhost, stage_app@'127.0.0.1';
SQL
test "$(app_sql -e 'SELECT COUNT(*) FROM projects')" = 3
if app_sql -e 'CREATE TABLE prohibited(id INT)' >/dev/null 2>&1; then exit 1; fi
if app_sql -e 'SELECT COUNT(*) FROM mysql.user' >/dev/null 2>&1; then exit 1; fi
echo 'PASS least-privilege access'
app_sql <<'SQL'
START TRANSACTION;
INSERT INTO users (id,name,email,password,created_at,updated_at)
VALUES (99999,'Phase 2 synthetic','phase02@example.invalid','synthetic-test',UTC_TIMESTAMP(),UTC_TIMESTAMP());
INSERT INTO next_sessions (token_hash,user_id,expires_at)
VALUES (REPEAT('a',64),99999,UTC_TIMESTAMP()+INTERVAL 1 HOUR);
UPDATE users SET name='Synthetic updated' WHERE id=99999;
SQL
test "$(app_sql -e 'SELECT (SELECT COUNT(*) FROM users WHERE id=99999)+(SELECT COUNT(*) FROM next_sessions WHERE user_id=99999)')" = 0
echo 'PASS synthetic CRUD transaction disconnect rollback'
app_sql <<'SQL'
START TRANSACTION;
INSERT INTO users (id,name,email,password,created_at,updated_at)
VALUES (99999,'Phase 2 synthetic','phase02@example.invalid','synthetic-test',UTC_TIMESTAMP(),UTC_TIMESTAMP());
INSERT INTO next_sessions (token_hash,user_id,expires_at) VALUES
 (REPEAT('a',64),99999,UTC_TIMESTAMP()+INTERVAL 1 HOUR),
 (REPEAT('b',64),99999,UTC_TIMESTAMP()-INTERVAL 1 HOUR);
COMMIT;
SQL
test "$(app_sql -e 'SELECT COUNT(*) FROM next_sessions s JOIN users u ON s.user_id=u.id WHERE u.id=99999 AND s.expires_at>UTC_TIMESTAMP()')" = 1
app_sql -e 'START TRANSACTION; DELETE FROM next_sessions WHERE user_id=99999; DELETE FROM users WHERE id=99999; COMMIT'
test "$(app_sql -e 'SELECT COUNT(*) FROM next_sessions WHERE user_id=99999')" = 0
echo 'PASS session relation, expiration selection and synthetic deletion'
before=$(app_sql -e 'SELECT * FROM projects WHERE id<=3 ORDER BY id' | sha256sum)
curl -fsS --max-time 12 https://shivpatel.in/api/v1/projects -o "$tmp/public.json"
python3 "$script_dir/reconcile-projects.py" "$tmp/public.json" > "$tmp/migration.sql"
sql st_phase02 < "$tmp/migration.sql"
test "$(app_sql -e 'SELECT GROUP_CONCAT(id ORDER BY id) FROM projects')" = '1,2,3,4,5,6'
test "$(app_sql -e 'SELECT * FROM projects WHERE id<=3 ORDER BY id' | sha256sum)" = "$before"
echo 'PASS project reconciliation and original rows untouched'
merged=$(app_sql -e 'SELECT * FROM projects ORDER BY id' | sha256sum)
sql st_phase02 < "$tmp/migration.sql"
test "$(app_sql -e 'SELECT * FROM projects ORDER BY id' | sha256sum)" = "$merged"
echo 'PASS idempotent replay'
app_sql -e "DELETE FROM projects WHERE id=4; UPDATE projects SET title='Conflict sentinel' WHERE id=5"
if sql st_phase02 < "$tmp/migration.sql" >"$tmp/conflict.log" 2>&1; then exit 1; fi
test "$(app_sql -e 'SELECT title FROM projects WHERE id=5')" = 'Conflict sentinel'
test "$(app_sql -e 'SELECT COUNT(*) FROM projects WHERE id=4')" = 0
app_sql -e "UPDATE projects SET title='Appointment Booking Plugin' WHERE id=5"
sql st_phase02 < "$tmp/migration.sql"
test "$(app_sql -e 'SELECT * FROM projects ORDER BY id' | sha256sum)" = "$merged"
echo 'PASS conflicting row rejected without overwrite'
docker rm -f "$db" >/dev/null
start_db
test "$(app_sql -e 'SELECT * FROM projects ORDER BY id' | sha256sum)" = "$merged"
echo 'PASS staging DB survives container recreation'

image=$(docker inspect -f '{{.Image}}' serveros-sasta-tengo-app-1)
docker run -d --pull=never --name "$app" --network "container:$db" --memory 768m --cpus 1 --pids-limit 160 \
  -e DB_HOST=127.0.0.1 -e DB_NAME=st_phase02 -e DB_USER=stage_app -e DB_PASSWORD="$app_password" \
  -e DB_SSL=false -e LOCAL_PREVIEW=0 -e MIGRATION_READ_ONLY=1 -e MAIL_DELIVERY_ENABLED=0 \
  -e ADMIN_EMAIL=phase02-owner@example.invalid -e APP_ORIGIN=http://localhost:3000 \
  -e RATE_LIMIT_SECRET="$app_password" "$image" >/dev/null
ready=0
for _ in $(seq 1 30); do
  if docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
docker exec -i "$app" node --input-type=module - < "$script_dir/test-stage-session.mjs"
