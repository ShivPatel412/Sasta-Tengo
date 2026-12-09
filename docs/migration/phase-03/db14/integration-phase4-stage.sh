#!/usr/bin/env bash
set -euo pipefail
umask 077
dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
image=${1:-sasta-tengo-phase03-candidate}

prefix="db14-integration-$$"
net="$prefix-net"; db="$prefix-db"; app="$prefix-app"; vol="$prefix-data"; media="$prefix-media"
tmp=$(mktemp -d)
password=$(openssl rand -hex 24); key=$(openssl rand -hex 32); cron=$(openssl rand -hex 32)
cleanup() {
 docker rm -f "$prefix-browser" "$prefix-n8n" "$app" "$db" >/dev/null 2>&1 || :
 docker volume rm "$vol" "$media" >/dev/null 2>&1 || :
 docker network rm "$net" >/dev/null 2>&1 || :
 rm -rf -- "$tmp"
}
trap cleanup EXIT
docker network create --internal "$net" >/dev/null
docker volume create "$vol" >/dev/null
docker volume create "$media" >/dev/null
limits=(--memory 768m --cpus 1 --pids-limit 192)
docker run -d --pull=never --name "$db" --network "$net" --network-alias database "${limits[@]}" \
 -v "$vol:/var/lib/mysql" -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=phase04 mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB "$@"; }
for _ in $(seq 1 45); do
 if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1; then break; fi
 sleep 1
done
sql -h127.0.0.1 -e 'SELECT 1' >/dev/null
docker exec sasta-db03c-restore mysqldump -uroot --no-data --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF restore_reconcile | sql phase04
for migration in 016-phase4-automation.sql 017-phase4-notifications.sql 019-phase4-monitoring.sql; do
 sql phase04 < "$dir/../../../../scripts/$migration"
done
sql <<SQL
CREATE USER 'stage'@'%' IDENTIFIED BY '$password';
GRANT SELECT,INSERT,UPDATE,DELETE ON phase04.* TO 'stage'@'%';
SQL
docker run --rm --pull=never --network none --user 0 --entrypoint sh -v "$media:/fixture" "$image" -c "chown 1000:1000 /fixture"
start_app() {
docker run -d --pull=never --name "$app" --network "$net" --network-alias studio "${limits[@]}" \
 --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges:true --init \
 --tmpfs /tmp:rw,noexec,nosuid,size=128m,uid=1000,gid=1000 --tmpfs /app/.next/cache:rw,noexec,nosuid,size=128m,uid=1000,gid=1000 \
 -v "$media:/app/media" \
 -e DB_HOST=database -e DB_NAME=phase04 -e DB_USER=stage -e DB_PASSWORD="$password" -e DB_SSL=false \
 -e APP_ORIGIN=http://127.0.0.1:3000 -e ADMIN_EMAIL=owner@example.invalid -e PROJECT_GITHUB_OWNER=fixture \
 -e AUTOMATION_CALLBACK_KEY="$cron" -e PROJECT_AUTOMATION_KEY="$key" -e CRON_SECRET="$cron" -e MEDIA_STORAGE_ROOT=/app/media -e LOCAL_PREVIEW=0 \
 -e MIGRATION_READ_ONLY=0 -e MAIL_DELIVERY_ENABLED=0 -e PROJECT_AUTOMATION_AUTO_PUBLISH=0 \
 -e RATE_LIMIT_SECRET="$password" "$1" >/dev/null
}
start_app "$image"
for _ in $(seq 1 30); do
 if docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec "$app" node --input-type=module -e "import sharp from 'sharp';import fs from 'node:fs';const data=[];for(const background of ['red','blue'])data.push((await sharp({create:{width:400,height:225,channels:3,background}}).png().toBuffer()).toString('base64'));fs.writeFileSync('/tmp/phase04-gallery.json',JSON.stringify(data))"
docker exec -i "$app" node --input-type=module - < "$dir/integration-stage.mjs"
docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-callback-http.acceptance.mjs"
docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-retry-http.acceptance.mjs"
docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-notification-db.acceptance.mjs"
docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-performance.acceptance.mjs"
docker logs "$app" 2>&1 | grep -E '"event":"api_failure"' | tail -8 || :
docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-monitoring-db.acceptance.mjs"
docker stats --no-stream --format "{{.Name}} CPU={{.CPUPerc}} MEM={{.MemUsage}}" "$app" "$db"
docker inspect "$app" --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{json .HostConfig.CapDrop}} {{json .HostConfig.SecurityOpt}} {{.HostConfig.Memory}} {{.HostConfig.NanoCpus}} {{.HostConfig.PidsLimit}} {{json .HostConfig.PortBindings}}'
test "$(docker inspect "$app" --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}}')" = "true 1000:1000"
test "$(docker exec "$app" id -u)" = 1000
docker exec "$app" sh -c 'test "$(grep "^CapEff:" /proc/self/status | tr -s "[:space:]" " " | cut -d" " -f2)" = 0000000000000000; grep -q "^NoNewPrivs:[[:space:]]*1" /proc/self/status; if touch /app/qa10-forbidden 2>/dev/null; then exit 1; fi'
test "$(docker network inspect "$net" --format '{{.Internal}}')" = true
test "$(docker inspect "$db" --format '{{json .HostConfig.PortBindings}}')" = '{}'
docker exec "$app" node scripts/phase4/container-health.mjs
snapshot() {
 docker exec "$app" node --input-type=module -e 'import {createHash} from "node:crypto";const p=await(await fetch("http://127.0.0.1:3000/api/v1/projects")).json();if(p.length!==1)throw Error("fixture count");const r=await fetch("http://127.0.0.1:3000"+p[0].poster);if(!r.ok)throw Error("media");console.log(createHash("sha256").update(JSON.stringify(p)).update(Buffer.from(await r.arrayBuffer())).digest("hex"))'
}
before=$(snapshot)
docker restart "$app" >/dev/null
for _ in $(seq 1 30); do
 if docker exec "$app" node scripts/phase4/container-health.mjs >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec "$app" node scripts/phase4/container-health.mjs
test "$(snapshot)" = "$before"
docker restart "$db" >/dev/null
for _ in $(seq 1 45); do
 if docker exec "$app" node scripts/phase4/container-health.mjs >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec "$app" node scripts/phase4/container-health.mjs
test "$(snapshot)" = "$before"
echo 'PASS non-root, read-only root, zero capabilities, private network, health and restart persistence'
# Roll back only this harness's isolated application, retaining its synthetic volumes.
if [[ -n "${QA10_PREVIOUS_IMAGE:-}" ]]; then
 previous=$(docker image inspect "$QA10_PREVIOUS_IMAGE" --format '{{.Id}}')
 current=$(docker image inspect "$image" --format '{{.Id}}')
 test "$previous" != "$current"
 test "$(docker network inspect "$net" --format '{{.Internal}}')" = true
 db_fingerprint() {
  sql -e "SELECT 'projects',COUNT(*) FROM projects UNION ALL SELECT 'contacts',COUNT(*) FROM contacts UNION ALL SELECT 'appointments',COUNT(*) FROM appointments UNION ALL SELECT 'executions',COUNT(*) FROM next_automation_executions UNION ALL SELECT 'outbox',COUNT(*) FROM next_mail_outbox UNION ALL SELECT 'health',COUNT(*) FROM next_backend_health_history" phase04 | sha256sum | cut -d' ' -f1
 }
 media_fingerprint() {
  docker exec "$app" sh -c 'cd /app/media && find . -type f -print0 | sort -z | xargs -0 -r sha256sum' | sha256sum | cut -d' ' -f1
 }
 ready() {
  for _ in $(seq 1 45); do
   if docker exec "$app" node scripts/phase4/container-health.mjs >/dev/null 2>&1; then return 0; fi
   sleep 1
  done
  return 1
 }
 db_before=$(db_fingerprint); media_before=$(media_fingerprint)
 docker rm -f "$app" >/dev/null
 start_app "$previous"
 ready
 test "$(docker inspect "$app" --format '{{.Image}}')" = "$previous"
 test "$(snapshot)" = "$before"
 test "$(db_fingerprint)" = "$db_before"
 test "$(media_fingerprint)" = "$media_before"
 echo "PASS previous image rollback: $previous; project response and media hashes unchanged; database row counts unchanged"
 docker rm -f "$app" >/dev/null
 start_app "$current"
 ready
 test "$(docker inspect "$app" --format '{{.Image}}')" = "$current"
 test "$(snapshot)" = "$before"
 test "$(db_fingerprint)" = "$db_before"
 test "$(media_fingerprint)" = "$media_before"
 echo "PASS restored updated candidate: $current; project response and media hashes unchanged; database row counts unchanged"
fi
# Actual n8n runtime execution on the same private synthetic network.
if [[ "${QA12_N8N_FIXTURE:-0}" = 1 ]]; then
 n8n_image=sha256:9a8d8dcea75667496695d7810d7e1fe018a65efb36cc499d347f3931b3957b5d
 docker image inspect "$n8n_image" >/dev/null
 fixture="$tmp/n8n-fixture"
 mkdir -m 700 "$fixture"
 # Generate the tracking identity through the real backend API, not a mock.
 tracking=$(docker exec "$app" node --input-type=module -e 'const key=process.env.AUTOMATION_CALLBACK_KEY,url="http://127.0.0.1:3000/api/jobs/automation-events";const post=async body=>{const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body)});if(!r.ok)throw Error("callback "+r.status);return r.json()};const t=await post({action:"begin",workflow_id:"qa05-n8n-runtime",workflow_name:"Synthetic n8n runtime",integration:"n8n",operation:"workflow",idempotency_key:"qa05-runtime"});const r=await post({id:String(t.id),version:Number(t.version),status:"running"});console.log(JSON.stringify({source:"shiv-dashboard",tracking_id:String(t.id),tracking_version:r.version,requestId:t.correlation_id,correlation_id:t.correlation_id}))')
 # Use a manual trigger and inject synthetic input in the isolated copy only.
 # The repository export remains inactive and retains production credential requirements.
 TRACKING="$tracking" CALLBACK_KEY="$cron" FIXTURE="$fixture" python3 - <<'PYFIX'
import json,os,pathlib
p=pathlib.Path(os.environ['FIXTURE'])
w=json.loads(pathlib.Path('control-room/automation-callback/workflow.fixture.json').read_text())
w['id']='qa05runtimefixture'
w['nodes'][0]['type']='n8n-nodes-base.manualTrigger'
w['nodes'][0]['typeVersion']=1
w['nodes'][0]['parameters']={}
n=w['nodes'][1]
n['parameters']['jsCode']=n['parameters']['jsCode'].replace('$input.first().json.body',json.dumps(json.loads(os.environ['TRACKING'])))
h=w['nodes'][2]['parameters']
h['url']='http://studio:3000/api/jobs/automation-events'
h['authentication']='none'
h.pop('genericAuthType',None)
h['sendHeaders']=True
h['headerParameters']={'parameters':[{'name':'Authorization','value':'Bearer '+os.environ['CALLBACK_KEY']}]}
(p/'workflow.json').write_text(json.dumps(w))
os.chmod(p/'workflow.json',0o644)
# Directory traversal is needed only for the isolated non-root container.
os.chmod(p,0o755)
PYFIX
 docker run --rm --pull=never --name "$prefix-n8n" --network "$net" --memory 768m --cpus 1 --pids-limit 192 -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false -e N8N_TEMPLATES_ENABLED=false -e N8N_LOG_LEVEL=error -v "$fixture:/fixture:ro" --entrypoint sh "$n8n_image" -c 'n8n import:workflow --input=/fixture/workflow.json >/tmp/import.log 2>&1 && n8n execute --id=qa05runtimefixture >/tmp/execute.log 2>&1'
 docker exec -i "$app" node --input-type=module - < "$dir/../../../../tests/phase4-n8n-fixture.acceptance.mjs"
fi
echo 'PASS all isolated backend integration and callback groups'
