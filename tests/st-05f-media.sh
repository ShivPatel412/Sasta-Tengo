#!/usr/bin/env bash
# Compiled upload-route acceptance with disposable database, files and network.
set -euo pipefail
image=${1:?Provide a local Sasta Tengo image}
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tag="st05f-$$-$RANDOM"
db="$tag-db"; app="$tag-app"; net="$tag-net"; vol="$tag-dbdata"; browser="$tag-browser"
browser_image=mcr.microsoft.com/playwright:v1.65.1-noble
docker image inspect "$image" mysql:8.4 "$browser_image" >/dev/null
tmp=$(mktemp -d /tmp/st05f-media.XXXXXXXX)
media="$tmp/store"
mkdir -m 750 "$media"
password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
cleanup() {
  docker rm -f -v "$app" "$db" "$browser" >/dev/null 2>&1 || :
  docker network rm "$net" >/dev/null 2>&1 || :
  docker volume rm "$vol" >/dev/null 2>&1 || :
  rm -rf -- "$tmp"
  local resource
  for resource in "container:$app" "container:$db" "container:$browser" "network:$net" "volume:$vol"; do
    if docker "${resource%%:*}" inspect "${resource#*:}" >/dev/null 2>&1; then
      echo "CLEANUP FAIL $resource"; exit 1
    fi
  done
  test ! -e "$tmp"
  echo 'CLEANUP PASS'
}
trap cleanup EXIT
wait_for() {
  local limit=$1; shift
  for ((i=0;i<limit;i++)); do "$@" >/dev/null 2>&1 && return; sleep 1; done
  echo 'Isolated dependency did not start' >&2; return 1
}
docker network create --internal "$net" >/dev/null
docker volume create "$vol" >/dev/null
docker run -d --pull=never --name "$db" --network "$net" -v "$vol:/var/lib/mysql" \
  -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=st05f mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB st05f; }
wait_for 60 docker exec -e MYSQL_PWD="$password" "$db" mysql -uroot -h127.0.0.1 -e 'SELECT 1'
cat "$src/scripts/000-fresh-portfolio.sql" "$src/scripts/001-next-support.sql" "$src/scripts/017-phase4-notifications.sql" "$src/scripts/003-project-automation.sql" | sql
sql <<'SQL'
INSERT INTO users(id,name,email,password,created_at,updated_at)
VALUES(1,'Synthetic owner','st05f-admin@example.invalid','unused',UTC_TIMESTAMP(),UTC_TIMESTAMP());
INSERT INTO next_sessions(token_hash,user_id,expires_at)
VALUES(SHA2(REPEAT('c',64),256),1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR));
INSERT INTO project_types(name,category,created_at,updated_at)
VALUES('Synthetic Media','Synthetic Media',UTC_TIMESTAMP(),UTC_TIMESTAMP());
SQL
start_app() {
  docker run -d --pull=never --name "$app" --network "$net" -v "$media:/app/media" \
    -e DB_HOST="$db" -e DB_NAME=st05f -e DB_USER=root -e DB_PASSWORD="$password" -e DB_SSL=false \
    -e MIGRATION_READ_ONLY=0 -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0 \
    -e PROJECT_AUTOMATION_KEY="$password" -e PROJECT_GITHUB_OWNER=fixture-owner -e PROJECT_AUTOMATION_AUTO_PUBLISH=0 \
    -e APP_ORIGIN=http://localhost:3000 -e ADMIN_EMAIL=st05f-admin@example.invalid \
    -e MEDIA_STORAGE_ROOT=/app/media "$image" >/dev/null
  wait_for 30 docker exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/projects").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
}
start_app
rc=0
log=$(docker exec -i "$app" node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdir,readFile,rename,rm,lstat,symlink,writeFile} from 'node:fs/promises';
import sharp from 'sharp';
import {readMedia,saveMedia} from './lib/local-media-storage.mjs';
import {database,query} from './lib/db.mjs';
import {saveLocalProjectImage,localProjectImage} from './lib/project-media.mjs';

const origin='http://localhost:3000';
const root='/app/media';
const auth='shiv_admin='+'c'.repeat(64);
const local=(name)=>root+'/'+name;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const picture=(format,color='red',width=16,height=12)=>sharp({create:{width,height,channels:3,background:color}}).toFormat(format).toBuffer();
const files=new Map();
let pass=0,fail=0;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function check(label,fn){
  try{await fn();pass++;console.log('PASS '+label);}
  catch(error){fail++;console.log('FAIL '+label+' '+error.message.replace(/\s+/g,' ').slice(0,220));}
}
async function req(path,{method='GET',body,type,session,automation=false}={}){
  const headers={};
  if(type) headers['content-type']=type;
  if(path.startsWith('/api/admin/')) headers.origin=origin;
  if(session) headers.cookie=auth;
  if(automation) headers.authorization='Bearer '+process.env.PROJECT_AUTOMATION_KEY;
  const r=await fetch('http://127.0.0.1:3000'+path,{method,headers,body,signal:AbortSignal.timeout(20000)});
  const raw=Buffer.from(await r.arrayBuffer());
  const json=r.headers.get('content-type')?.includes('json')?JSON.parse(raw.toString()):null;
  return {status:r.status,headers:r.headers,body:raw,json};
}
const upload=(bytes,type='application/octet-stream',session=true)=>req('/api/admin/upload',{method:'POST',body:bytes,type,session});
const expect=(result,status)=>assert.equal(result.status,status);
const fileFor=(bytes,ext)=>digest(bytes)+'.'+ext;
try {
for(const [format,ext] of [['jpeg','jpg'],['png','png'],['gif','gif'],['webp','webp']]){
  await check('authenticated_'+format,async()=>{
    const bytes=await picture(format);
    const r=await upload(bytes,'image/'+format);
    expect(r,200);
    const name=fileFor(bytes,ext);assert.equal(r.json.url,'/api/media/projects/'+name);
    files.set(format,{url:r.json.url,bytes,name});
  });
}
await check('public_exact_bytes_and_type',async()=>{
  assert.equal(files.size,4);
  for(const [format,item] of files){
    const r=await req(item.url);expect(r,200);
    assert.equal(r.headers.get('content-type'),'image/'+format);assert.equal(r.headers.get('x-content-type-options'),'nosniff');
    assert.deepEqual(r.body,item.bytes);
  }
});
await check('unauthorized_upload',async()=>expect(await upload(files.get('png').bytes,'application/octet-stream',false),401));
await check('invalid_and_mismatched_mime',async()=>{
  const png=files.get('png').bytes;
  expect(await upload(png,'text/plain'),415);
  expect(await upload(png,'image/jpeg'),415);
  expect(await upload(Buffer.from('not a real image'),'image/png'),422);
});
await check('file_size_limit',async()=>expect(await upload(Buffer.alloc(4_000_001),'image/png'),413));
await check('chunked_upload_and_stream_size_limit',async()=>{
  const chunks=parts=>new ReadableStream({start(controller){for(const part of parts)controller.enqueue(part);controller.close();}});
  const send=body=>fetch('http://127.0.0.1:3000/api/admin/upload',{method:'POST',
    headers:{origin,cookie:auth,'content-type':'image/png'},body,duplex:'half',signal:AbortSignal.timeout(20000)});
  const png=files.get('png').bytes;
  assert.equal((await send(chunks([png.subarray(0,10),png.subarray(10)]))).status,200);
  assert.equal((await send(chunks([png,Buffer.alloc(4_000_001-png.length)]))).status,413);
});
await check('corrupted_decoding',async()=>{
  const bytes=files.get('png').bytes.subarray(0,26);
  expect(await upload(bytes,'image/png'),422);
  await assert.rejects(lstat(local('projects/'+fileFor(bytes,'png'))),{code:'ENOENT'});
});
await check('pixel_limit',async()=>{
  const bytes=await picture('png','blue',4001,4000);
  assert(bytes.length<4_000_000);
  expect(await upload(bytes,'image/png'),422);
});
await check('traversal_validation',async()=>{
  await assert.rejects(readMedia('../fixture',files.get('png').name));
  await assert.rejects(readMedia('projects','../fixture.png'));
});
await check('private_media_routes',async()=>{
  const privateImage=await saveMedia(await picture('png','green'),'photos');
  expect(await req('/api/media/photos/'+privateImage.filename),404);
  expect(await req('/api/admin/project-media/'+files.get('png').name),404);
  const previous=process.cwd();
  process.chdir(root);
  try {
    const bytes=files.get('png').bytes;
    const url=await saveLocalProjectImage(bytes);
    const name=url.split('/').at(-1);
    assert.deepEqual((await localProjectImage(name)).bytes,bytes);
    expect(await req(url,{session:true}),404);
    expect(await req('/api/media/projects/'+privateImage.filename),404);
  } finally {process.chdir(previous);}
});
await check('symlink_file_read_and_dedup_rejected',async()=>{
  const bytes=await picture('png','magenta'), name=fileFor(bytes,'png');
  const target=local('synthetic-target.png'), destination=local('projects/'+name);
  await writeFile(target,bytes);await symlink(target,destination);
  try {
    const status=(await req('/api/media/projects/'+name)).status;
    const saved=(await upload(bytes,'image/png')).status;
    assert.equal(status,404);assert.equal(saved,503);
    assert.deepEqual(await readFile(target),bytes);
  } finally {await rm(destination);await rm(target);}
});
await check('symlink_category_read_and_write_rejected',async()=>{
  const directory=local('projects'), moved=local('synthetic-directory');
  await rename(directory,moved);await symlink(moved,directory);
  try {
    const status=(await req(files.get('png').url)).status;
    const created=(await upload(await picture('png','orange'),'image/png')).status;
    assert.equal(status,404);assert.equal(created,503);
  } finally {await rm(directory);await rename(moved,directory);}
});
await check('concurrent_dedup_and_atomic_visibility',async()=>{
  const bytes=await picture('png','purple',512,512), name=fileFor(bytes,'png');
  const path=local('projects/'+name);
  await assert.rejects(lstat(path),{code:'ENOENT'});
  const uploads=Promise.all(Array.from({length:5},()=>upload(bytes,'image/png')));
  const samples=await Promise.all(Array.from({length:8},async(_,i)=>{
    await pause(i*5);
    try{return await readFile(path);}catch(error){if(error.code!=='ENOENT')throw error;return null;}
  }));
  for(const r of await uploads){expect(r,200);assert.equal(r.json.url,'/api/media/projects/'+name);}
  for(const sample of samples)if(sample)assert.deepEqual(sample,bytes);
  assert.deepEqual(await readFile(path),bytes);
  assert.equal((await readdir(local('projects'))).filter(value=>value===name).length,1);
});
await check('failed_write_cleans_temporary_files',async()=>{
  const bytes=await picture('png','yellow'), name=fileFor(bytes,'png');
  const path=local('projects/'+name);
  await writeFile(path,'synthetic different bytes',{flag:'wx'});
  try {
    expect(await upload(bytes,'image/png'),503);
    assert.equal((await readFile(path)).toString(),'synthetic different bytes');
    assert(!(await readdir(local('projects'))).some(value=>value.startsWith('.upload-')));
  } finally {await rm(path);}
});
const project={title:'Synthetic upload project',description:'Isolated fixture',category:'Synthetic Media',order:0,is_featured:false,
  github_url:'https://github.com/fixture-owner/example',live_url:'https://example.invalid/',
  image:files.get('jpeg').url,poster:files.get('png').url,gallery:[files.get('gif').url,files.get('webp').url],technologies:['Node.js']};
await check('project_image_gallery_cover_round_trip',async()=>{
  const r=await req('/api/admin/projects',{method:'POST',session:true,type:'application/json',body:JSON.stringify(project)});
  expect(r,200);
  const list=await req('/api/v1/projects');expect(list,200);
  const [row]=list.json;assert.equal(row.image,project.image);assert.equal(row.poster_url,project.poster);assert.deepEqual(row.gallery_urls,project.gallery);
});
await check('automation_local_upload_and_draft',async()=>{
  const media=await req('/api/jobs/projects',{method:'POST',automation:true,type:'application/octet-stream',body:files.get('png').bytes});
  expect(media,200);assert.equal(media.json.url,project.poster);
  const data={repository:'fixture-owner/example',revision:'a'.repeat(64),manual_approval:true,project,
    provenance:{generated_at:new Date().toISOString(),text_model:'synthetic',image_model:'synthetic',
      screenshot_url:project.live_url,captured_at:new Date().toISOString(),warnings:[]}};
  const draft=body=>req('/api/jobs/projects',{method:'POST',automation:true,type:'application/json',body:JSON.stringify(body)});
  expect(await draft({...data,project:{...project,poster:'/api/media/projects/'+'f'.repeat(64)+'.png'}}),422);
  const r=await draft(data);
  expect(r,200);assert.equal(r.json.status,'pending');
  const [row]=await query('SELECT status FROM project_automation_drafts WHERE repository=?',[data.repository]);
  assert.equal(row.status,'pending');
  assert.equal(Number((await query('SELECT COUNT(*) AS count FROM projects'))[0].count),1);
});
await check('no_temporary_files',async()=>assert(!(await readdir(local('projects'))).some(name=>name.startsWith('.upload-'))));
console.log('FIXTURE '+files.get('png').name);
console.log('ROUTES PASS='+pass+' FAIL='+fail);
} finally {await database().end();}
process.exitCode=fail?1:0;
JS
) || rc=$?
printf '%s\n' "$log"
fixture=$(awk '/^FIXTURE /{print $2}' <<<"$log")
test "$fixture" && [[ "$fixture" =~ ^[a-f0-9]{64}\.png$ ]]
docker rm -f "$app" >/dev/null
start_app
after=$(docker exec "$app" node -e 'const {createHash}=require("node:crypto");fetch("http://127.0.0.1:3000/api/media/projects/"+process.argv[1]).then(async r=>{if(!r.ok)throw Error();console.log(createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex"));}).catch(()=>process.exit(1))' "$fixture")
test "$after" = "${fixture%.png}"
echo 'PASS persistence_after_container_recreation'
cat >"$tmp/browser.html" <<HTML
<!doctype html><output id="result">WAIT</output><script>
const img=new Image(); img.onload=()=>{document.querySelector('#result').textContent=img.naturalWidth===16&&img.naturalHeight===12?'DECODED':'BAD_DIMENSIONS';}; img.onerror=()=>{document.querySelector('#result').textContent='FAILED';}; img.src='http://$app:3000/api/media/projects/$fixture'; document.body.append(img);
</script>
HTML
chmod 644 "$tmp/browser.html"
browser_output=$(docker run --rm --pull=never --name "$browser" --network "$net" -v "$tmp/browser.html:/tmp/fixture.html:ro" \
  --entrypoint sh "$browser_image" -c 'set -eu; chrome=$(find /ms-playwright -type f -name chrome -print -quit); test -n "$chrome"; "$chrome" --headless --no-sandbox --disable-dev-shm-usage --disable-background-networking --dump-dom file:///tmp/fixture.html 2>/dev/null')
grep -q '<output id="result">DECODED</output>' <<<"$browser_output"
echo 'PASS chromium_decoded_uploaded_image'
test "$rc" = 0
