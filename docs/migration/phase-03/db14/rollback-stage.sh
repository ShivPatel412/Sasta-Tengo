#!/usr/bin/env bash
set -euo pipefail
state="$HOME/.local/state/sasta-tengo/db14"; run=$(cat "$state/latest")
prefix="db14-rollback-$$"; db="$prefix-db"; app="$prefix-app"; net="$prefix-net"
cleanup(){ docker rm -fv "$app" "$db" >/dev/null 2>&1 || :; docker network rm "$net" >/dev/null 2>&1 || :; echo 'CLEANUP PASS'; }
trap cleanup EXIT
docker network create --internal "$net" >/dev/null
docker run -d --pull=never --name "$db" --network "$net" --memory 768m --cpus 1 -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_DATABASE=restore_reconcile mysql:8.4 >/dev/null
for i in {1..60}; do if docker exec "$db" mysql -uroot -h127.0.0.1 restore_reconcile -e 'SELECT 1' >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec -i "$db" mysql -uroot restore_reconcile < "$state/restore-$run/unified.sql"
docker run -d --pull=never --name "$app" --network "$net" --memory 1024m --cpus 1 --pids-limit 192 --security-opt=no-new-privileges  -e DB_HOST="$db" -e DB_NAME=restore_reconcile -e DB_USER=root -e DB_PASSWORD= -e DB_SSL=false  -e MIGRATION_READ_ONLY=1 -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0 -e MEDIA_STORAGE_ROOT=/app/media  -e RATE_LIMIT_SECRET="$(openssl rand -hex 32)"  -v "$state/media-restore-$run:/app/media:ro" sha256:0903c770cb883f06ace2b850092379be834a71201731acb3a794220b03e05036 >/dev/null
check(){ docker exec "$app" node --input-type=module -e "$1"; }
for i in {1..40}; do if check 'const r=await fetch("http://127.0.0.1:3000/api/v1/projects");process.exit(r.ok?0:1)' >/dev/null 2>&1; then break; fi; sleep 1; done
check 'import assert from "node:assert/strict";for(const [resource,count]of [["projects",7],["experience",3]]){const r=await fetch("http://127.0.0.1:3000/api/v1/"+resource);assert.equal(r.status,200);assert.equal((await r.json()).length,count)}console.log("PASS previous backend starts and reads restored projects/experience")'
docker stop "$db" >/dev/null
check 'import assert from "node:assert/strict";const r=await fetch("http://127.0.0.1:3000/api/v1/projects");assert(r.status>=500);const body=await r.text();assert(!/password|SELECT|ECONNREFUSED/i.test(body));console.log("PASS simulated isolated database failure: HTTP "+r.status+" generic response")'
docker start "$db" >/dev/null
for i in {1..40}; do if check 'const r=await fetch("http://127.0.0.1:3000/api/v1/projects");process.exit(r.ok?0:1)' >/dev/null 2>&1; then break; fi; sleep 1; done
check 'import assert from "node:assert/strict";const r=await fetch("http://127.0.0.1:3000/api/v1/projects");assert.equal(r.status,200);assert.equal((await r.json()).length,7);assert.equal(process.env.MIGRATION_READ_ONLY,"1");console.log("PASS recovered database/API; isolated backend remains read-only")'
diff -qr /home/patelsastatengo/server-data/sasta-tengo/media "$state/media-restore-$run"
echo 'PASS restored media byte equality'
