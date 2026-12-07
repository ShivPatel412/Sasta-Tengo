#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pw=${1:?Pass the cached Playwright node_modules directory}
out="$root/screenshots"
mkdir -p "$out"
scratch=$(mktemp -d)
prefix="studio-phase03-$$"
db="$prefix-db"; net="$prefix-net"; volume="$prefix-dbdata"
password=$(openssl rand -hex 24)
fixture='Synthetic Phase 3 dashboard password'
cleanup() {
 docker rm -f "$prefix-browser" "$prefix-baseline" "$prefix-studio" "$db" >/dev/null 2>&1 || :
 docker volume rm "$volume" >/dev/null 2>&1 || :
 docker network rm "$net" >/dev/null 2>&1 || :
 rm -rf -- "$scratch"
}
trap cleanup EXIT
openssl req -x509 -nodes -newkey rsa:2048 -keyout "$scratch/key.pem" -out "$scratch/cert.pem" -days 1  -subj '/CN=phase03.test' -addext 'subjectAltName=DNS:*.phase03.test' >/dev/null 2>&1
chmod 644 "$scratch/cert.pem"; chmod 600 "$scratch/key.pem"
docker network create --internal "$net" >/dev/null
docker volume create "$volume" >/dev/null
limits=(--memory=768m --cpus=1 --pids-limit=192)
docker run -d --pull=never --name "$db" --network "$net" --network-alias database "${limits[@]}"  -v "$volume:/var/lib/mysql" -e MYSQL_ROOT_PASSWORD="$password" mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB "$@"; }
for _ in $(seq 1 45); do
 if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1; then break; fi
 sleep 1
done
sql -h127.0.0.1 -e 'SELECT 1' >/dev/null
docker exec shiv-master-mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump -uroot --no-data --single-transaction --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF shiv_master_local' > "$scratch/schema.sql"
dbhash=$(docker run --rm --pull=never --network none -e FIXTURE="$fixture" --entrypoint node sasta-tengo-phase03-candidate -e 'console.log(require("bcryptjs").hashSync(process.env.FIXTURE,4))')
sql -e "CREATE USER 'stage'@'%' IDENTIFIED BY '$password'"
for side in baseline studio; do
 schema="phase03_$side"
 sql -e "CREATE DATABASE $schema CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT SELECT,INSERT,UPDATE,DELETE ON $schema.* TO 'stage'@'%'"
 sql "$schema" < "$scratch/schema.sql"
 sql "$schema" <<SQL
INSERT INTO users(id,name,email,password,created_at,updated_at) VALUES
 (1,'Studio test owner','owner@example.invalid','$dbhash','2026-01-01','2026-01-01'),
 (2,'Studio test member','member@example.invalid','$dbhash','2026-01-01','2026-01-01');
INSERT INTO project_types(id,name,category,created_at,updated_at) VALUES (1,'Synthetic','Synthetic','2026-01-01','2026-01-01');
INSERT INTO projects(id,title,description,category,created_at,updated_at)
 WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<22)
 SELECT i,CONCAT('Synthetic project ',LPAD(i,2,'0')),'Dashboard parity fixture','Synthetic','2026-01-01','2026-01-01' FROM seq;
INSERT INTO contacts(id,name,email,subject,message,is_read,created_at,updated_at) VALUES
 (1,'Synthetic new contact','contact@example.invalid','Fixture question','Synthetic contact body',0,'2026-01-01','2026-01-01'),
 (2,'Synthetic read contact','read@example.invalid','Fixture reply','Synthetic reply body',1,'2026-01-01','2026-01-01');
INSERT INTO services(id,title,description,created_at,updated_at) VALUES
 (1,'Synthetic service','Appointment fixture','2026-01-01','2026-01-01');
INSERT INTO appointments(id,service_id,client_name,client_email,client_phone,appointment_date,created_at,updated_at) VALUES
 (1,1,'Synthetic booking','booking@example.invalid','5550100','2027-01-02 12:00:00','2026-01-01','2026-01-01');
INSERT INTO next_booking_mutex(id) VALUES (1);
INSERT INTO next_sessions(token_hash,user_id,expires_at) VALUES (SHA2(REPEAT('e',64),256),1,'2020-01-01');
SQL
 image=sasta-tengo-phase03-candidate
 if [ "$side" = baseline ]; then image=sasta-tengo-phase03-history; fi
 docker run -d --pull=never --name "$prefix-$side" --network "$net" --network-alias "$side" "${limits[@]}"   -e DB_HOST=database -e DB_NAME="$schema" -e DB_USER=stage -e DB_PASSWORD="$password" -e DB_SSL=false   -e MASTER_DASHBOARD_ENABLED=1 -e MIGRATION_READ_ONLY=1 -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0   -e ADMIN_EMAIL=owner@example.invalid -e RATE_LIMIT_SECRET="$(openssl rand -hex 32)"   -e APP_ORIGIN="https://$side.phase03.test:3443" -e MEDIA_STORAGE_ROOT=/tmp/media "$image" >/dev/null
 for _ in $(seq 1 30); do
  if docker exec "$prefix-$side" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then break; fi
  sleep 1
 done
 docker exec "$prefix-$side" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
done
docker run --rm --pull=never --name "$prefix-browser" --network "$net" --memory 1024m --cpus 2 --pids-limit 225  --add-host baseline.phase03.test:127.0.0.1 --add-host studio.phase03.test:127.0.0.1 \
 --add-host www.phase03.test:127.0.0.1 --shm-size 256m -e FIXTURE="$fixture" -e TZ=UTC -e NODE_PATH=/pw  -v "$pw:/pw:ro" -v "$root/browser-stage.cjs:/test/browser-stage.cjs:ro"  -v "$scratch/cert.pem:/test/cert.pem:ro" -v "$scratch/key.pem:/test/key.pem:ro"  -v "$out:/screenshots" mcr.microsoft.com/playwright:v1.65.1-noble node /test/browser-stage.cjs
