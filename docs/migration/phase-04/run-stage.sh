#!/usr/bin/env bash
set -euo pipefail
umask 077
dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
image=${1:-sasta-tengo-phase03-candidate}
pw=${2:?Provide cached Playwright node_modules}
prefix="studio-phase04-$$"
net="$prefix-net"; db="$prefix-db"; app="$prefix-app"; vol="$prefix-data"
tmp=$(mktemp -d)
password=$(openssl rand -hex 24); key=$(openssl rand -hex 32); cron=$(openssl rand -hex 32)
cleanup() {
 docker rm -f "$prefix-browser" "$prefix-n8n" "$app" "$db" >/dev/null 2>&1 || :
 docker volume rm "$vol" >/dev/null 2>&1 || :
 docker network rm "$net" >/dev/null 2>&1 || :
 rm -rf -- "$tmp"
}
trap cleanup EXIT
docker network create --internal "$net" >/dev/null
docker volume create "$vol" >/dev/null
limits=(--memory 768m --cpus 1 --pids-limit 192)
docker run -d --pull=never --name "$db" --network "$net" --network-alias database "${limits[@]}" \
 -v "$vol:/var/lib/mysql" -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=phase04 mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB "$@"; }
for _ in $(seq 1 45); do
 if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1; then break; fi
 sleep 1
done
sql -h127.0.0.1 -e 'SELECT 1' >/dev/null
docker exec shiv-master-mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump -uroot --no-data --single-transaction --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF shiv_master_local' | sql phase04
sql <<SQL
CREATE USER 'stage'@'%' IDENTIFIED BY '$password';
GRANT SELECT,INSERT,UPDATE,DELETE ON phase04.* TO 'stage'@'%';
SQL
docker run -d --pull=never --name "$app" --network "$net" --network-alias studio "${limits[@]}" \
 --tmpfs /app/media:rw,noexec,nosuid,uid=1000,gid=1000 \
 -e DB_HOST=database -e DB_NAME=phase04 -e DB_USER=stage -e DB_PASSWORD="$password" -e DB_SSL=false \
 -e APP_ORIGIN=http://127.0.0.1:3000 -e ADMIN_EMAIL=owner@example.invalid -e PROJECT_GITHUB_OWNER=fixture \
 -e PROJECT_AUTOMATION_KEY="$key" -e CRON_SECRET="$cron" -e MEDIA_STORAGE_ROOT=/app/media -e LOCAL_PREVIEW=0 \
 -e MIGRATION_READ_ONLY=0 -e MAIL_DELIVERY_ENABLED=0 -e PROJECT_AUTOMATION_AUTO_PUBLISH=0 \
 -e RATE_LIMIT_SECRET="$password" "$image" >/dev/null
for _ in $(seq 1 30); do
 if docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then break; fi
 sleep 1
done
docker run --rm --pull=never --name "$prefix-browser" --network none --memory 768m --shm-size 256m \
 -e NODE_PATH=/pw -v "$pw:/pw:ro" -i mcr.microsoft.com/playwright:v1.65.1-noble node - > "$tmp/gallery.json" <<'JS'
const {chromium}=require('/pw/playwright');
(async()=>{const browser=await chromium.launch({args:['--no-sandbox']});try{
 const p=await browser.newPage({viewport:{width:400,height:225}});
 const images=[];
 for(const [label,color] of [['Synthetic README cover','#16302b'],['Synthetic project screenshot','#525c98']]){
  await p.setContent('<body style="background:'+color+';color:white"><h1>'+label+'</h1></body>');
  images.push((await p.screenshot()).toString('base64'));
 }
 console.log(JSON.stringify(images));
}finally{await browser.close();}})().catch(e=>{console.error(e.message);process.exit(1);});
JS
docker exec -i "$app" sh -c 'cat > /tmp/phase04-gallery.json' < "$tmp/gallery.json"
docker exec -i "$app" node --input-type=module - < "$dir/integration-stage.mjs"
openssl req -x509 -nodes -newkey rsa:2048 -keyout "$tmp/smtp.key" -out "$tmp/smtp.crt" -days 1 \
 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost' >/dev/null 2>&1
for part in key crt; do
 docker exec -i "$app" sh -c "umask 077; cat > /tmp/phase04-smtp.$part" < "$tmp/smtp.$part"
done
docker exec -i -e NODE_EXTRA_CA_CERTS=/tmp/phase04-smtp.crt "$app" node --input-type=module - < "$dir/smtp-stage.mjs"
STAGE_KEY="$key" python3 - "$tmp" <<'PY'
from pathlib import Path
import json,os,sys
fixture={
"id":"StudioPhase04abc","name":"Studio phase 4 synthetic automation readback","active":False,"settings":{},
"nodes":[
 {"id":"manual","name":"Manual Trigger","type":"n8n-nodes-base.manualTrigger","typeVersion":1,"position":[0,0],"parameters":{}},
 {"id":"read","name":"Read Studio draft status","type":"n8n-nodes-base.httpRequest","typeVersion":4.2,"position":[200,0],
  "parameters":{"url":"http://studio:3000/api/jobs/projects","sendHeaders":True,
   "headerParameters":{"parameters":[{"name":"Authorization","value":"Bearer "+os.environ["STAGE_KEY"]}]}}}
],
"connections":{"Manual Trigger":{"main":[[{"node":"Read Studio draft status","type":"main","index":0}]]}}
}
p=Path(sys.argv[1])/'workflow.json'
p.write_text(json.dumps(fixture));p.chmod(0o644)
PY
docker run --rm --pull=never --name "$prefix-n8n" --network "$net" --memory 768m \
 --tmpfs /home/node/.n8n:rw,uid=1000,gid=1000 \
 -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false -e N8N_TEMPLATES_ENABLED=false \
 -v "$tmp/workflow.json:/fixture.json:ro" --entrypoint /bin/sh docker.n8n.io/n8nio/n8n:latest -ec 'n8n import:workflow --input=/fixture.json >/dev/null && n8n execute --id=StudioPhase04abc --rawOutput' > "$tmp/n8n.log" 2>&1 || { echo 'FAIL isolated n8n execution'; sed "s/$key/[fixture-secret]/g" "$tmp/n8n.log" | tail -10 | cut -c1-220; exit 1; }
if ! grep -q 'fixture/phase04' "$tmp/n8n.log" || ! grep -q 'published' "$tmp/n8n.log" || ! grep -q 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' "$tmp/n8n.log"; then
 echo 'FAIL no matching n8n revision status in result'
 sed "s/$key/[fixture-secret]/g" "$tmp/n8n.log" | tail -12 | cut -c1-220
 exit 1
fi
echo 'PASS isolated n8n authenticates and reads persisted project revision and status'
