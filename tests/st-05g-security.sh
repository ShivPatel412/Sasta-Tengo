#!/usr/bin/env bash
# Security/transaction acceptance on a local compiled image and a dedicated DML user.
set -euo pipefail
image=${1:?Provide a local Sasta Tengo image}
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tag="st05g-$$-$RANDOM"
db="$tag-db"; app="$tag-app"; peer="$tag-peer"; net="$tag-net"; vol="$tag-data"
root_password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
app_password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
day=$(date -u -d '+10 days' +%F)
cleanup() {
  docker rm -f -v "$app" "$peer" "$db" >/dev/null 2>&1 || :
  docker network rm "$net" >/dev/null 2>&1 || :
  docker volume rm "$vol" >/dev/null 2>&1 || :
  local resource
  for resource in "container:$app" "container:$peer" "container:$db" "network:$net" "volume:$vol"; do
    if docker "${resource%%:*}" inspect "${resource#*:}" >/dev/null 2>&1; then echo "CLEANUP FAIL $resource"; exit 1; fi
  done
  echo 'CLEANUP PASS'
}
trap cleanup EXIT
docker image inspect "$image" mysql:8.4 >/dev/null
docker network create --internal "$net" >/dev/null
docker volume create "$vol" >/dev/null
limits=(--memory=768m --cpus=1 --pids-limit=160 --security-opt=no-new-privileges)
docker run -d --pull=never --name "$db" --network "$net" "${limits[@]}" -v "$vol:/var/lib/mysql" \
  -e MYSQL_ROOT_PASSWORD="$root_password" -e MYSQL_DATABASE=st05g mysql:8.4 >/dev/null
wait_for() {
  local limit=$1; shift
  for ((i=0;i<limit;i++)); do "$@" >/dev/null 2>&1 && return; sleep 1; done
  echo 'Isolated dependency did not start' >&2; return 1
}
sql() { docker exec -i -e MYSQL_PWD="$root_password" "$db" mysql -uroot -NB st05g "$@"; }
wait_for 60 docker exec -e MYSQL_PWD="$root_password" "$db" mysql -uroot -h127.0.0.1 -e 'SELECT 1'
cat "$src/scripts/000-fresh-portfolio.sql" "$src/scripts/001-next-support.sql" "$src/scripts/017-phase4-notifications.sql" "$src/scripts/002-dashboard-appearance.sql" "$src/scripts/003-project-automation.sql" | sql
sql <<SQL
CREATE USER 'st05g_app'@'%' IDENTIFIED BY '$app_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON st05g.* TO 'st05g_app'@'%';
INSERT INTO services(id,title,description,created_at,updated_at) VALUES
 (1,'Fixture One','Synthetic',UTC_TIMESTAMP(),UTC_TIMESTAMP()), (2,'Fixture Two','Synthetic',UTC_TIMESTAMP(),UTC_TIMESTAMP());
SQL
start_app() {
  local readonly=$2 trusted=$3
  docker run -d --pull=never --name "$1" --network "$net" "${limits[@]}" --tmpfs /app/media:rw,nosuid,nodev,noexec,size=16m,uid=1000,gid=1000 \
    -e DB_HOST="$db" -e DB_NAME=st05g -e DB_USER=st05g_app -e DB_PASSWORD="$app_password" -e DB_SSL=false \
    -e MIGRATION_READ_ONLY="$readonly" -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0 \
    -e MEDIA_STORAGE_ROOT=/app/media -e ADMIN_EMAIL=st05g-owner@example.invalid \
    -e 'APP_ORIGIN=http://localhost:3000' -e RATE_LIMIT_SECRET="$app_password" \
    -e TRUST_CF_CONNECTING_IP="$trusted" -e PROJECT_AUTOMATION_KEY="$root_password" "$image" >/dev/null
  wait_for 30 docker exec "$1" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
}
start_app "$app" 0 1
start_app "$peer" 1 0
test "$(docker network inspect "$net" --format '{{.Internal}}')" = true
for target in "$app" "$peer" "$db"; do
  test "$(docker inspect "$target" --format '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}} {{.HostConfig.PidsLimit}} {{.HostConfig.Privileged}} {{len .HostConfig.PortBindings}} {{len .NetworkSettings.Networks}}')" = '805306368 1000000000 160 false 0 1'
done
echo 'PASS docker_resource_limits_and_isolation'
sql <<'SQL'
CREATE TRIGGER st05g_contact_overlap BEFORE INSERT ON contacts FOR EACH ROW DO SLEEP(0.15);
DELIMITER //
CREATE TRIGGER st05g_outbox_failure BEFORE INSERT ON next_mail_outbox FOR EACH ROW
BEGIN
  IF NEW.kind='contact' AND EXISTS (SELECT 1 FROM contacts WHERE id=NEW.record_id AND subject='ST05G Rollback') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ST05G_INTERNAL_ONLY';
  END IF;
END//
DELIMITER ;
SQL
docker exec -i "$app" node --input-type=module - "$peer" "$day" <<'JS'
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {query,database} from './lib/db.mjs';
import {clientIp} from './lib/rate-limit.mjs';
const [peer,day]=process.argv.slice(2);
const origin='http://localhost:3000';
const owner='st05g-owner@example.invalid';
const member='st05g-member@example.invalid';
const pwd='Synthetic fixture passphrase';
const hash=await bcrypt.hash(pwd,4);
await query("INSERT INTO users(id,name,email,password,created_at,updated_at) VALUES (1,'Owner',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP()),(2,'Member',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())",[owner,hash,member,hash]);
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const expired='e'.repeat(64), regular='a'.repeat(64);
await query('INSERT INTO next_sessions(token_hash,user_id,expires_at) VALUES (?,1,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND)),(?,2,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR))',[tokenHash(expired),tokenHash(regular)]);
let passed=0,failed=0, cookie;
async function check(name,fn){try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.log('FAIL '+name+' '+String(e.message).replace(/\s+/g,' ').slice(0,220));}}
async function req(path,{host='127.0.0.1',method='GET',data,raw,auth,ip='198.51.100.1',requestOrigin=origin,site,type,secret}={}){
  const headers={'cf-connecting-ip':ip};
  if(requestOrigin)headers.origin=requestOrigin;
  if(site)headers['sec-fetch-site']=site;
  if(auth)headers.cookie=auth;
  if(secret)headers.authorization='Bearer '+secret;
  if(data!==undefined||raw!==undefined)headers['content-type']=type||'application/json';
  const r=await fetch('http://'+host+':3000'+path,{method,headers,body:raw??(data===undefined?undefined:JSON.stringify(data)),signal:AbortSignal.timeout(12000)});
  return {status:r.status,headers:r.headers,body:await r.text()};
}
const post=(path,data,opts={})=>req(path,{method:'POST',data,...opts});
const lead=(subject,overrides={})=>({name:"D'Arcy & Co",email:'st05g@example.invalid',subject,message:'A quote for Research <Design> & Review.',...overrides});
const contact=(subject,ip,overrides)=>post('/api/v1/contacts',lead(subject,overrides),{ip});
const tally=async sql=>Number((await query(sql))[0].count);
const code=(r,status)=>assert.equal(r.status,status);
const active=()=>req('/api/admin/session',{auth:cookie});
try{
await check('owner_auth_secure_cookie_and_hashed_session',async()=>{
  const login=await post('/api/admin/login',{email:owner,password:pwd}); code(login,200);
  const set=login.headers.get('set-cookie');cookie=set.split(';')[0];
  for(const attribute of [/HttpOnly/i,/; Secure/i,/SameSite=strict/i,/Max-Age=28800/i])assert.match(set,attribute);
  const token=cookie.slice('shiv_admin='.length);
  assert.match(token,/^[a-f0-9]{64}$/);
  const [s]=await query('SELECT token_hash,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),expires_at) remaining FROM next_sessions WHERE user_id=1 AND token_hash=?',[tokenHash(token)]);
  assert(s.remaining>28700&&s.remaining<=28800);assert.notEqual(s.token_hash,token);
  code(await active(),200);
});
await check('expired_session_and_nonadmin_rejected',async()=>{
  code(await req('/api/admin/session',{auth:'shiv_admin='+expired}),401);
  code(await req('/api/admin/session',{auth:'shiv_admin='+regular}),401);
  code(await post('/api/admin/login',{email:member,password:pwd}),401);
});
await check('origin_and_csrf_guards',async()=>{
  for(const opts of [{requestOrigin:null},{requestOrigin:'https://other.example.invalid'},{site:'cross-site'}])
    code(await post('/api/admin/logout',{}, {auth:cookie,...opts}),403);
  code(await active(),200);
});
await check('api_secrets_gated_and_not_disclosed',async()=>{
  const route='/api/jobs/projects';
  for(const secret of [undefined,'fixture-invalid-key']){
    const r=await req(route,{secret});code(r,401);
    assert(!r.body.includes(process.env.PROJECT_AUTOMATION_KEY));
  }
  const authorized=await req(route,{secret:process.env.PROJECT_AUTOMATION_KEY});code(authorized,200);
  assert.deepEqual(JSON.parse(authorized.body),{data:[]});
});
await check('read_only_business_writes_do_not_mutate',async()=>{
  const count=await tally('SELECT COUNT(*) AS count FROM next_rate_limits');
  code(await post('/api/v1/contacts',lead('Read only'),{host:peer}),503);
  code(await post('/api/admin/projects',{}, {auth:cookie,host:peer}),503);
  code(await req('/api/admin/upload',{host:peer,method:'POST',auth:cookie,raw:Buffer.from('synthetic'),type:'application/octet-stream'}),503);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_rate_limits'),count);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM contacts'),0);
});
await check('invalid_fields_and_json',async()=>{
  code(await contact('Invalid','198.51.100.2',{email:'invalid',is_read:true}),422);
  code(await req('/api/v1/contacts',{method:'POST',raw:'{',ip:'198.51.100.2'}),400);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM contacts'),0);
});
await check('bound_values_and_text_rendering',async()=>{
  code(await contact('Quoted text','198.51.100.3'),201);
  const [row]=await query('SELECT name,message FROM contacts WHERE subject=?',['Quoted text']);
  assert.equal(row.name,lead('').name);assert.equal(row.message,lead('').message);
  const rendered=renderToStaticMarkup(createElement('p',null,row.message));
  assert.match(rendered,/&lt;Design&gt; &amp; Review/);assert(!rendered.includes('<Design>'));
});
await check('only_configured_proxy_identity_is_used',async()=>{
  const request=new Request(origin,{headers:{'cf-connecting-ip':'198.51.100.17','x-forwarded-for':'203.0.113.4','x-real-ip':'203.0.113.5'}});
  const fallback=new Request(origin,{headers:{'x-forwarded-for':'203.0.113.4','x-real-ip':'203.0.113.5'}});
  assert.equal(clientIp(request),'198.51.100.17');assert.equal(clientIp(fallback),'local');
});
await check('concurrent_quota_exactly_five',async()=>{
  const responses=await Promise.all(Array.from({length:9},(_,i)=>contact('Quota '+i,'198.51.100.10')));
  assert.equal(responses.filter(r=>r.status===201).length,5);
  assert.equal(responses.filter(r=>r.status===429).length,4);
  assert.equal(await tally("SELECT COUNT(*) AS count FROM contacts WHERE subject LIKE 'Quota %'"),5);
});
await check('concurrent_contact_dedup_and_atomic_outbox',async()=>{
  const responses=await Promise.all(Array.from({length:3},()=>contact('Concurrent identical','198.51.100.11')));
  for(const r of responses)code(r,201);
  assert.equal(await tally("SELECT COUNT(*) AS count FROM contacts WHERE subject='Concurrent identical'"),1);
  assert.equal(await tally("SELECT COUNT(*) AS count FROM next_mail_outbox o JOIN contacts c ON o.record_id=c.id WHERE o.kind='contact' AND c.subject='Concurrent identical'"),1);
});
await check('booking_mutex_global_under_concurrency',async()=>{
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_booking_mutex WHERE id=1'),1);
  const requests=[1,2].map(service_id=>post('/api/v1/appointments',{service_id,client_name:'Synthetic',client_email:'booking@example.invalid',client_phone:'+911234567890',appointment_date:day+'T12:00:00Z'},{ip:'198.51.100.12'}));
  assert.deepEqual((await Promise.all(requests)).map(r=>r.status).sort(),[201,422]);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM appointments'),1);
});
await check('rollback_errors_are_generic_and_pool_recovers',async()=>{
  const outbox=await tally('SELECT COUNT(*) AS count FROM next_mail_outbox');
  const responses=await Promise.all(Array.from({length:6},(_,i)=>contact('ST05G Rollback','198.51.100.'+(30+i))));
  for(const r of responses){
    code(r,503);assert.equal(JSON.parse(r.body).message,'The service is temporarily unavailable. Please try again.');
    assert(!r.body.includes('ST05G_INTERNAL_ONLY')&&!r.body.includes(process.env.DB_PASSWORD));
  }
  assert.equal(await tally("SELECT COUNT(*) AS count FROM contacts WHERE subject='ST05G Rollback'"),0);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_mail_outbox'),outbox);
  const recovery=await Promise.all([51,52,53].map(i=>contact('Recovered '+i,'198.51.100.'+i)));
  for(const r of recovery)code(r,201);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_mail_outbox'),outbox+3);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_mail_outbox WHERE sent_at IS NOT NULL OR attempts<>0'),0);
});
await check('least_privilege_no_ddl_or_global_grants',async()=>{
  const grants=(await query('SHOW GRANTS')).flatMap(Object.values);
  assert.equal(grants.length,2);
  assert(grants.every(g=>!g.includes('WITH GRANT OPTION')));
  assert(grants.some(g=>g.startsWith('GRANT USAGE ON *.*')));
  assert(grants.some(g=>g.startsWith('GRANT SELECT, INSERT, UPDATE, DELETE ON '+String.fromCharCode(96)+'st05g'+String.fromCharCode(96)+'.*')));
  await assert.rejects(database().query('CREATE TABLE st05g.synthetic_denied(id INT)'),{code:'ER_TABLEACCESS_DENIED_ERROR'});
});
await check('logout_invalidates_session_and_cookie',async()=>{
  const logout=await post('/api/admin/logout',{}, {auth:cookie});code(logout,200);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  assert.equal(await tally('SELECT COUNT(*) AS count FROM next_sessions WHERE user_id=1 AND expires_at>UTC_TIMESTAMP()'),0);
  code(await active(),401);
});
} finally {await database().end();}
console.log('API PASS='+passed+' FAIL='+failed);
process.exitCode=failed?1:0;
JS
