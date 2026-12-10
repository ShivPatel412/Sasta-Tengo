#!/usr/bin/env bash
# Isolated project CRUD and dashboard contract checks against a compiled local image.
set -euo pipefail
image=${1:?Provide a local Sasta Tengo image}
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tag="st05e-$$-$RANDOM"
db="$tag-db"; app="$tag-app"; peer="$tag-peer"; net="$tag-net"; volume="$tag-dbdata"
password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
cleanup() {
  docker rm -f -v "$app" "$peer" "$db" >/dev/null 2>&1 || :
  docker network rm "$net" >/dev/null 2>&1 || :
  docker volume rm "$volume" >/dev/null 2>&1 || :
  local resource
  for resource in "container:$app" "container:$peer" "container:$db" "network:$net" "volume:$volume"; do
    if docker "${resource%%:*}" inspect "${resource#*:}" >/dev/null 2>&1; then
      echo "CLEANUP FAIL $resource"; exit 1
    fi
  done
  echo 'CLEANUP PASS'
}
trap cleanup EXIT
docker image inspect "$image" mysql:8.4 >/dev/null
docker network create --internal "$net" >/dev/null
docker volume create "$volume" >/dev/null
docker run -d --pull=never --name "$db" --network "$net" -v "$volume:/var/lib/mysql" \
  -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=st05e mysql:8.4 >/dev/null
wait_for() {
  local limit=$1; shift
  for ((i=0;i<limit;i++)); do
    "$@" >/dev/null 2>&1 && return
    sleep 1
  done
  echo 'Isolated dependency did not start' >&2; return 1
}
wait_for 60 docker exec -e MYSQL_PWD="$password" "$db" mysql -uroot -h127.0.0.1 -e 'SELECT 1'
cat "$src/scripts/000-fresh-portfolio.sql" "$src/scripts/001-next-support.sql" "$src/scripts/017-phase4-notifications.sql" "$src/scripts/002-dashboard-appearance.sql" |
  docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot st05e
start_app() {
  docker run -d --pull=never --name "$1" --network "$net" \
    -e DB_HOST="$db" -e DB_NAME=st05e -e DB_USER=root -e DB_PASSWORD="$password" -e DB_SSL=false \
    -e MIGRATION_READ_ONLY="$2" -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0 \
    -e APP_ORIGIN=http://localhost:3000 -e ADMIN_EMAIL=st05e-owner@example.invalid \
    -e MEDIA_BASE_URL=/storage/ -e RATE_LIMIT_SECRET="$password" "$image" >/dev/null
  wait_for 30 docker exec "$1" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
}
start_app "$app" 0
start_app "$peer" 1
docker exec -i "$app" node --input-type=module - "$peer" <<'JS'
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {createHash} from 'node:crypto';
import {query, database} from './lib/db.mjs';

const peer = process.argv[2];
const origin = 'http://localhost:3000';
const owner = 'st05e-owner@example.invalid';
const member = 'st05e-member@example.invalid';
const fixturePassword = 'ST05E-synthetic-passphrase';
const hash = await bcrypt.hash(fixturePassword, 4);
await query("INSERT INTO users(id,name,email,password,created_at,updated_at) VALUES (1,'Owner',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP()),(2,'Member',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())", [owner,hash,member,hash]);
const memberToken = 'b'.repeat(64);
await query('INSERT INTO next_sessions(token_hash,user_id,expires_at) VALUES (?,2,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR))',[createHash('sha256').update(memberToken).digest('hex')]);

let cookie, categoryId, otherId, projectId, orderedId;
let passed = 0, failed = 0;
const counts = async () => (await query('SELECT (SELECT COUNT(*) FROM projects) AS projects,(SELECT COUNT(*) FROM project_types) AS types'))[0];
async function check(label, fn) {
  try { await fn(); passed++; console.log('PASS '+label); }
  catch (error) { failed++; console.log('FAIL '+label+' '+error.message.replace(/\s+/g,' ').slice(0,260)); }
}
async function req(path,{method='GET',body,auth=cookie,host='127.0.0.1',requestOrigin=origin,site}={}) {
  const headers = {'cf-connecting-ip':'198.51.100.50'};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (requestOrigin) headers.origin = requestOrigin;
  if (auth) headers.cookie = auth;
  if (site) headers['sec-fetch-site'] = site;
  const res = await fetch('http://'+host+':3000'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(15000)});
  const raw = await res.text();
  return {status:res.status,body:res.headers.get('content-type')?.includes('json') ? JSON.parse(raw) : raw,headers:res.headers};
}
const admin = (path,options) => req('/api/admin/'+path,options);
const publicApi = path => req('/api/v1/projects'+path);
const expected = (response,status) => assert.equal(response.status,status);
const write = (method,body,extra={}) => ({method,body,...extra});
const project = {title:'Synthetic project',description:'Isolated description',category:'ST05E Studio',is_featured:false,order:20,
  github_url:'https://github.com/example/project',live_url:'https://example.invalid/project',image:'https://example.invalid/image.png',
  poster:'projects/cover.png',gallery:['projects/photo.png','https://example.invalid/photo.webp'],technologies:['React','MySQL']};
const categoryIds = async () => Object.fromEntries((await admin('types')).body.data.map(item=>[item.category,item.id]));
const publicTitles = async path => (await publicApi(path)).body.map(item=>item.title);
try {
await check('dashboard_projects_route',async()=>{
  const r=await req('/dashboard/projects',{auth:null});expected(r,200);assert.match(r.body,/Dashboard/);
});
await check('anonymous_and_nonadministrator_rejected',async()=>{
  expected(await admin('projects',{auth:null}),401);
  expected(await admin('projects',write('POST',project,{auth:null})),401);
  expected(await admin('projects',{auth:'shiv_admin='+memberToken}),401);
  expected(await admin('login',write('POST',{email:member,password:fixturePassword},{auth:null})),401);
  assert.equal(Number((await counts()).projects),0);
});
await check('owner_login_and_session',async()=>{
  const r=await admin('login',write('POST',{email:owner,password:fixturePassword},{auth:null}));expected(r,200);
  const header=r.headers.get('set-cookie');assert.match(header,/HttpOnly/i);assert.match(header,/SameSite=strict/i);assert.match(header,/Secure/i);
  cookie=header.split(';')[0];
  const session=await admin('session');expected(session,200);assert.equal(session.body.user.email,owner);assert.equal(session.body.readOnly,false);
});
await check('category_create_and_list',async()=>{
  expected(await admin('types',write('POST',{name:project.category})),200);
  expected(await admin('types',write('POST',{name:'ST05E Other'})),200);
  const ids=await categoryIds();categoryId=ids[project.category];otherId=ids['ST05E Other'];assert(categoryId&&otherId);
  assert((await admin('categories')).body.some(row=>row.category===project.category));
});
await check('duplicate_category_rejected_without_writes',async()=>{
  const before=await counts();
  expected(await admin('types',write('POST',{name:project.category})),409);
  assert.deepEqual(await counts(),before);
});
await check('create_project_and_public_visibility',async()=>{
  expected(await admin('projects',write('POST',project)),200);
  const r=await admin('projects?search=Synthetic');expected(r,200);assert.equal(Number(r.body.count),1);
  projectId=r.body.data[0].id;
  assert.deepEqual(await publicTitles('/category/'+encodeURIComponent(project.category)),[project.title]);
  const p=await publicApi('/'+projectId);expected(p,200);assert.equal(p.body.title,project.title);
});
await check('json_gallery_technologies_and_image_paths',async()=>{
  const r=await admin('projects/'+projectId);expected(r,200);
  const a=r.body.data[0];
  assert.deepEqual(a.technologies,project.technologies);assert.deepEqual(a.gallery,project.gallery);
  assert.deepEqual(a.gallery_urls,['/storage/projects/photo.png',project.gallery[1]]);
  assert.equal(a.poster_url,'/storage/projects/cover.png');assert.equal(a.image,project.image);assert.equal(a.is_featured,false);
  const [row]=await query("SELECT JSON_TYPE(gallery) AS gallery,JSON_TYPE(technologies) AS technologies FROM projects WHERE id=?",[projectId]);
  assert.equal(row.gallery,'ARRAY');assert.equal(row.technologies,'ARRAY');
});
await check('edit_and_feature_toggle',async()=>{
  project.title='Synthetic edited';project.is_featured=true;
  expected(await admin('projects/'+projectId,write('PUT',project)),200);
  assert.deepEqual(await publicTitles('/featured'),[project.title]);
  project.is_featured=false;
  expected(await admin('projects/'+projectId,write('PUT',project)),200);
  assert.deepEqual(await publicTitles('/featured'),[]);
});
await check('public_project_order',async()=>{
  const ordered={...project,title:'Synthetic first',order:3,category:'ST05E Other'};
  expected(await admin('projects',write('POST',ordered)),200);
  const data=(await publicApi('')).body;orderedId=data[0].id;
  assert.deepEqual(data.map(item=>item.title),[ordered.title,project.title]);
});
await check('project_counts_dashboard_public_database',async()=>{
  const stats=await admin('stats');expected(stats,200);assert.equal(Number(stats.body.counts.projects),2);
  assert.equal(Number((await admin('projects')).body.count),2);assert.equal(Number((await counts()).projects),2);
  assert.equal((await publicApi('')).body.length,2);assert(stats.body.recentProjects.some(row=>row.id===projectId&&row.title===project.title));
});
await check('invalid_project_fields_and_unknown_category',async()=>{
  const before=await counts();
  for(const partial of [{title:''},{order:-1},{category:'Unknown synthetic'},{gallery:'[]'},{technologies:{label:'React'}}]) {
    expected(await admin('projects',write('POST',{...project,...partial})),422);
  }
  assert.deepEqual(await counts(),before);
});
await check('github_and_live_urls_validate',async()=>{
  const before=await counts();
  for(const key of ['github_url','live_url'])expected(await admin('projects',write('POST',{...project,[key]:'ftp://example.invalid/project'})),422);
  assert.deepEqual(await counts(),before);
});
await check('malformed_http_image_urls_rejected',async()=>{
  const before=await counts();
  for(const override of [{image:'https://'},{poster:'https://'},{gallery:['https://']}]) {
    expected(await admin('projects',write('POST',{...project,...override})),422);
  }
  assert.deepEqual(await counts(),before);
});
await check('csrf_origin_missing_foreign_and_cross_site',async()=>{
  const before=await counts();
  for(const options of [{requestOrigin:null},{requestOrigin:'https://other.example.invalid'},{site:'cross-site'}]) {
    expected(await admin('projects',write('POST',project,options)),403);
  }
  assert.deepEqual(await counts(),before);
});
await check('read_only_blocks_project_and_category_writes',async()=>{
  const before=await counts();
  const a=await admin('session',{host:peer});expected(a,200);assert.equal(a.body.readOnly,true);
  for(const [path,method,body] of [['projects','POST',project],['projects/'+projectId,'PUT',project],['projects/'+projectId,'DELETE'],['types','POST',{name:'read only'}],['types/'+categoryId,'DELETE']]) {
    expected(await admin(path,write(method,body,{host:peer})),503);
  }
  assert.deepEqual(await counts(),before);
});
await check('in_use_category_cannot_be_deleted',async()=>{
  expected(await admin('types/'+categoryId,write('DELETE')),409);
  assert.equal((await categoryIds())[project.category],categoryId);
});
await check('category_rename_conflict_and_atomic_rollback',async()=>{
  expected(await admin('types/'+categoryId,write('PUT',{name:'ST05E Other'})),409);
  await database().query("CREATE TRIGGER st05e_rename_failure BEFORE UPDATE ON projects FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ST05E synthetic rename failure'");
  try { expected(await admin('types/'+categoryId,write('PUT',{name:'ST05E Broken rename'})),503); }
  finally { await database().query('DROP TRIGGER st05e_rename_failure'); }
  const ids=await categoryIds();
  assert.equal(ids[project.category],categoryId);assert.equal(ids['ST05E Broken rename'],undefined);
  assert.deepEqual(await publicTitles('/category/'+encodeURIComponent(project.category)),[project.title]);
});
await check('category_rename_preserves_project_membership',async()=>{
  const previous=project.category;
  expected(await admin('types/'+categoryId,write('PUT',{name:'ST05E Renamed'})),200);
  project.category='ST05E Renamed';
  assert.equal((await categoryIds())[project.category],categoryId);
  assert.deepEqual(await publicTitles('/category/'+encodeURIComponent(project.category)),[project.title]);
  assert.deepEqual(await publicTitles('/category/'+encodeURIComponent(previous)),[]);
  assert.equal((await admin('projects/'+projectId)).body.data[0].category,project.category);
});
await check('delete_projects_and_update_counts',async()=>{
  // Remove any synthetic rows an unexpected acceptance result created.
  for(const row of (await admin('projects')).body.data)expected(await admin('projects/'+row.id,write('DELETE')),200);
  expected(await publicApi('/'+projectId),404);expected(await publicApi('/'+orderedId),404);
  assert.equal(Number((await admin('stats')).body.counts.projects),0);
  assert.equal(Number((await admin('projects')).body.count),0);
});
await check('delete_unused_categories',async()=>{
  for(const id of [categoryId,otherId])expected(await admin('types/'+id,write('DELETE')),200);
  assert.equal(Number((await counts()).types),0);
});
} finally { await database().end(); }
console.log('TOTAL PASS='+passed+' FAIL='+failed);
process.exitCode=failed ? 1 : 0;
JS
