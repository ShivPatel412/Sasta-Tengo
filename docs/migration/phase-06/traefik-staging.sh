#!/usr/bin/env bash
set -euo pipefail
p=studio-p06-$$
tmp=$(mktemp -d)
trap 'docker rm -f "$p-app" "$p-router" >/dev/null 2>&1 || :; docker network rm "$p" >/dev/null 2>&1 || :; rm -rf -- "$tmp"' EXIT
openssl req -x509 -nodes -newkey rsa:2048 -keyout "$tmp/tls.key" -out "$tmp/tls.crt" -days 1 -subj /CN=studio.phase06.test -addext 'subjectAltName=DNS:studio.phase06.test' 2>/dev/null
chmod 755 "$tmp"
cat > "$tmp/routes.yml" <<'YAML'
http:
  routers:
    studio:
      rule: Host(`studio.phase06.test`)
      entryPoints: [secure]
      tls: {}
      service: studio
  services:
    studio:
      loadBalancer:
        servers:
          - url: http://app:3000
tls:
  certificates:
    - certFile: /config/tls.crt
      keyFile: /config/tls.key
YAML
docker network create --internal "$p" >/dev/null
docker run -d --pull=never --name "$p-app" --network "$p" --network-alias app --entrypoint node sasta-tengo-phase03-candidate -e 'require("http").createServer((q,s)=>{let n=0;q.on("data",c=>n+=c.length);q.on("end",()=>s.end(JSON.stringify({proto:q.headers["x-forwarded-proto"],host:q.headers.host,bytes:n,path:q.url})));}).listen(3000,"0.0.0.0")' >/dev/null
docker run -d --pull=never --name "$p-router" --network "$p" --network-alias router -v "$tmp:/config:ro" traefik:3.7.13 --entrypoints.secure.address=:443 --providers.file.filename=/config/routes.yml >/dev/null
docker exec -i "$p-app" node - /dev/stdin <<'JS'
const assert=require("node:assert/strict"), https=require("node:https");
(async()=>{await new Promise(r=>setTimeout(r,1000));const call=host=>new Promise((resolve,reject)=>{const q=https.request({hostname:"router",servername:"studio.phase06.test",path:"/api/fixture",method:"POST",rejectUnauthorized:false,headers:{host}},s=>{let body="";s.on("data",c=>body+=c);s.on("end",()=>resolve([s.statusCode,body]));});q.on("error",reject);q.end("fixture bytes");});const [status,data]=await call("studio.phase06.test");assert.equal(status,200);assert.deepEqual(JSON.parse(data),{proto:"https",host:"studio.phase06.test",bytes:13,path:"/api/fixture"});assert.equal((await call("other.phase06.test"))[0],404);console.log("PASS isolated TLS transport, hostname separation, forwarded protocol, API path and POST body");})().catch(e=>{console.error(e.message);process.exit(1);})
JS
