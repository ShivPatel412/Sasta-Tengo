#!/usr/bin/env bash
set -euo pipefail
p=studio-p09-$$
d=$(mktemp -d)
chmod 755 "$d"
trap 'docker rm -fv "$p-old" "$p-new" "$p-bad" "$p-router" "$p-db" >/dev/null 2>&1 || :; docker network rm "$p" >/dev/null 2>&1 || :; rm -rf -- "$d"' EXIT
docker network create --internal "$p" >/dev/null
password=$(openssl rand -hex 24)
docker run --pull=never -d --name "$p-db" --network "$p" --network-alias db --memory 768m \
 -e MYSQL_ROOT_PASSWORD="$password" mysql:8.4 >/dev/null
sql(){ docker exec -i -e MYSQL_PWD="$password" "$p-db" mysql -uroot -h127.0.0.1 "$@"; }
for _ in $(seq 1 45); do if sql -e 'SELECT 1' >/dev/null 2>&1; then break; fi; sleep 1; done
sql -e "CREATE DATABASE phase09; CREATE USER 'stage'@'%' IDENTIFIED BY '$password'; GRANT SELECT ON phase09.* TO 'stage'@'%'"
sql phase09 < scripts/000-fresh-portfolio.sql
for spec in old:sasta-tengo-phase03-history new:sasta-tengo-phase03-candidate bad:sasta-tengo-phase03-candidate; do
 side=${spec%%:*}; image=${spec#*:}; schema=phase09
 if [[ "$side" = bad ]]; then schema=missing_phase09; fi
 docker run --pull=never -d --name "$p-$side" --network "$p" --network-alias "$side" --memory 512m --cpus 1 \
 -e LOCAL_PREVIEW=0 -e DB_HOST=db -e DB_NAME="$schema" -e DB_USER=stage -e DB_PASSWORD="$password" -e DB_SSL=false -e MIGRATION_READ_ONLY=1 -e MAIL_DELIVERY_ENABLED=0 "$image" >/dev/null
done
route() {
 cat > "$d/.route.tmp" <<YAML
http:
  routers:
    studio:
      rule: Host(\`studio.phase09.test\`)
      entryPoints: [web]
      service: studio
      middlewares: [revision]
  middlewares:
    revision:
      headers:
        customResponseHeaders:
          X-Stage-Origin: $1
  services:
    studio:
      loadBalancer:
        servers:
          - url: http://$1:3000
YAML
 mv -f "$d/.route.tmp" "$d/route.yml"
}
route old
docker run --pull=never -d --name "$p-router" --network "$p" --network-alias router \
 -v "$d:/config:ro" traefik:3.7.13 --entrypoints.web.address=:80 --providers.file.directory=/config >/dev/null
probe() {
 docker exec -i "$p-old" node - "$1" "$2" "${3:-}" <<'JS'
const assert=require('node:assert/strict');const [target,mode,expected]=process.argv.slice(2);
(async()=>{const base='http://'+target+(target==='router'?'':':3000');const headers={host:'studio.phase09.test'};
const check=p=>new Promise((resolve,reject)=>{const q=require("node:http").get(base+p,{headers,signal:AbortSignal.timeout(2500)},r=>{let b="";r.on("data",c=>b+=c);r.on("end",()=>resolve({status:r.statusCode,ok:r.statusCode===200,headers:{get:k=>r.headers[k]},text:async()=>b,json:async()=>JSON.parse(b)}));});q.on("error",reject);});
if(mode==='verify'){const r=await check('/api/v1/projects');assert(r.ok, 'projects HTTP ' + r.status);assert.deepEqual(await r.json(),[]);if(expected)assert.equal(r.headers.get('x-stage-origin'),expected);const login=await check('/dashboard/login');assert(login.ok);const body=await login.text();assert(body.includes('Dashboard'));}else{const r=await check('/api/v1/projects');assert(r.status>=500);}
})().catch(e=>{console.error(e.message);process.exit(1);})
JS
}
wait_probe() { for _ in $(seq 1 12); do if probe "$@" >/dev/null 2>&1; then return; fi; sleep 1; done; probe "$@"; }
wait_probe router verify old
wait_probe bad bad
if probe bad verify >/dev/null 2>&1; then exit 1; fi
probe router verify old
echo 'PASS failed candidate rejected and previous route remains healthy'
wait_probe new verify
route new
wait_probe router verify new
grep -q 'http://new:3000' "$d/route.yml"
echo 'PASS healthy candidate functional gate and isolated route switch'
route old
wait_probe router verify old
grep -q 'http://old:3000' "$d/route.yml"
echo 'PASS previous image and routing configuration restored'
