#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
archive=${1:?Protected recovery directory}
backup=${2:?Verified Studio backup directory}
key=${3:?Separate Studio backup key}
image=${4:-sasta-tengo-final-blockers:staging}
p="studio-final-$$"
database="$p-db";app="$p-app";net="$p-net"
password=$(openssl rand -hex 28)
cleanup(){
 docker rm -fv "$app" "$database" >/dev/null 2>&1 || :
 docker network rm "$net" >/dev/null 2>&1 || :
}
trap cleanup EXIT
(cd "$backup"; sha256sum --quiet -c SHA256SUMS)
docker network create --internal "$net" >/dev/null
docker run --pull=never -d --name "$database" --network "$net" --network-alias database --memory 768m \
 -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=studio_final_blockers mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$database" mysql -uroot -NB studio_final_blockers "$@"; }
for _ in $(seq 1 45);do if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1;then break;fi;sleep 1;done
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$key" -in "$backup/local.sql.gz.enc" | gzip -dc | sql
sql -e "CREATE USER 'stage'@'%' IDENTIFIED BY '$password'; GRANT SELECT,INSERT,UPDATE,DELETE ON studio_final_blockers.* TO 'stage'@'%'"
read_only=0
start_app(){
 docker run --pull=never -d --name "$app" --network "$net" --memory 768m --pids-limit 180 \
  --tmpfs /private-studio:rw,nosuid,nodev,noexec,uid=1000,gid=1000,size=96m \
  --tmpfs /public-media:rw,nosuid,nodev,noexec,uid=1000,gid=1000,size=16m \
  -v "$archive/original-db-export:/archive/original-db-export:ro" \
  -v "$archive/portfolio-blob-export:/archive/portfolio-blob-export:ro" \
  -v "$archive/instagram-media:/archive/instagram-media:ro" \
  -v "$archive/project-media:/archive/project-media:ro" \
  -e DB_HOST=database -e DB_USER=stage -e DB_PASSWORD="$password" -e DB_SSL=false -e DB_NAME=studio_final_blockers \
  -e ADMIN_EMAIL=stage-owner@example.invalid -e APP_ORIGIN=http://127.0.0.1:3000 -e RATE_LIMIT_SECRET="$password" \
  -e MIGRATION_READ_ONLY="$read_only" -e MAIL_DELIVERY_ENABLED=0 -e PROJECT_AUTOMATION_AUTO_PUBLISH=0 \
  -e LOCAL_PREVIEW=0 -e MASTER_DASHBOARD_ENABLED=1 -e STUDIO_PRIVATE_MEDIA_ROOT=/private-studio -e MEDIA_STORAGE_ROOT=/public-media \
  "$image" >/dev/null
 for _ in $(seq 1 30);do
  if docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1;then return;fi
  sleep 1
 done
 docker logs --tail 4 "$app" >&2
 return 1
}
start_app
docker exec -i "$app" node --input-type=module - < "$here/reconcile-stage.mjs"
docker exec -i "$app" node --input-type=module - < "$here/test-private-media.mjs"
docker rm -fv "$app" "$database" >/dev/null
docker network rm "$net" >/dev/null
echo 'PASS isolated containers, mounts and network removed'
