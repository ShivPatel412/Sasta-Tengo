import http from 'node:http';
import {verifyProxyRequest}
  from '../../../../lib/trusted-proxy.mjs';

const testSecret = 'ab'.repeat(32);

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const bytes=Buffer.from('synthetic runtime media');const digest=createHash('sha256').update(bytes).digest('hex');
let calls=0,pass=0,fail=0;
const server=http.createServer(async(req,res)=>{
 calls++;let body='';for await(const c of req)body+=c;
 if(req.url.includes('timeout')){setTimeout(()=>res.end('{}'),16000);return}
 if(req.url.includes('outage')){req.socket.destroy();return}
 if(req.url.includes('redirect')){res.writeHead(302,{location:'https://example.invalid/'});res.end();return}
 if(req.url.startsWith('/api/media/')){res.writeHead(200,{'content-type':'image/png','content-length':bytes.length});res.end(bytes);return}

 let verified=null;

 if(req.method==='POST'){
   const incoming=new Request(
     'http://127.0.0.1:18992'+req.url,
     {
       method:'POST',
       headers:req.headers,
       body
     }
   );

   verified=await verifyProxyRequest(
     incoming,
     Buffer.from(body),
     testSecret
   );
 }

 res.setHeader('content-type','application/json');

 res.end(JSON.stringify({
   path:req.url,
   method:req.method,
   body,
   authorization:!!req.headers.authorization,
   cookie:!!req.headers.cookie,
   origin:req.headers.origin??null,
   ip:verified?.ip??null
 }));

});
await new Promise(r=>server.listen(18992,'127.0.0.1',r));
const base='http://127.0.0.1:18991';
async function test(name,fn){try{await fn();pass++;console.log('PASS '+name)}catch(e){fail++;console.log('FAIL '+name+': '+e.message)}}
for(let i=0;i<40;i++){try{await fetch(base);break}catch{await new Promise(r=>setTimeout(r,500))}}
for(const path of ['projects','experience','education','services'])await test(path+' forwarding',async()=>{const r=await fetch(base+'/api/v1/'+path);assert.equal(r.status,200);assert.equal((await r.json()).path,'/api/v1/'+path);assert.equal(r.headers.get('cache-control'),'no-store')});
for(const path of ['contacts','appointments','project-requests'])await test(path+' POST body/credentials',async()=>{const r=await fetch(base+'/api/v1/'+path,{method:'POST',body:'{"synthetic":true}',headers:{'content-type':'application/json',authorization:'synthetic','cookie':'synthetic=1',origin:base,'cf-connecting-ip':'198.51.100.99'}});const d=await r.json();assert.equal(d.method,'POST');assert.equal(d.body,'{"synthetic":true}');assert.equal(d.authorization,false);assert.equal(d.cookie,false)});
await test('private API blocked',async()=>assert.equal((await fetch(base+'/api/admin/projects')).status,404));
await test('incorrect method blocked',async()=>assert.equal((await fetch(base+'/api/v1/projects',{method:'DELETE'})).status,404));
await test('media checksum and cache',async()=>{const r=await fetch(base+'/api/media/projects/'+digest+'.png');assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/immutable/);assert.equal(Buffer.from(await r.arrayBuffer()).equals(bytes),true)});
await test('private media blocked',async()=>assert.equal((await fetch(base+'/api/media/private/x.png')).status,404));
await test('dashboard redirect',async()=>{const r=await fetch(base+'/dashboard/projects',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://studio.shivpatel.in/dashboard/projects')});
await test('static asset binding',async()=>{const r=await fetch(base+'/');assert.equal(r.status,200)});
await test('upstream redirect blocked',async()=>assert.equal((await fetch(base+'/api/v1/projects?redirect=1')).status,503));
await test('outage/no replay',async()=>{const before=calls;const r=await fetch(base+'/api/v1/contacts?outage=1',{method:'POST',body:'{}',headers:{'cf-connecting-ip':'198.51.100.99'}});assert.equal(r.status,503);assert.equal(calls-before,1)});
await test('backend deadline returns 503 without retry',async()=>{const before=calls;assert.equal((await fetch(base+'/api/v1/contacts?timeout=1',{method:'POST',body:'{}',headers:{'cf-connecting-ip':'198.51.100.99'}})).status,503);assert.equal(calls-before,1)});
await test('CORS preflight denied',async()=>assert.equal((await fetch(base+'/api/v1/contacts',{method:'OPTIONS',headers:{origin:'https://attacker.invalid'}})).status,404));
await test('cross-origin write rejection',async()=>{const before=calls;const r=await fetch(base+'/api/v1/contacts',{method:'POST',body:'{}',headers:{origin:'https://attacker.invalid'}});assert.equal(r.status,403);assert.equal(calls,before)});
await test('OPEN client identity acceptance',async()=>{const r=await fetch(base+'/api/v1/contacts',{method:'POST',body:'{}',headers:{'cf-connecting-ip':'198.51.100.99'}});assert.notEqual((await r.json()).ip,null)});
server.close();console.log('TOTAL PASS='+pass+' FAIL='+fail);process.exitCode=fail?1:0;
