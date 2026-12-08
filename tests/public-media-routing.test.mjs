import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker,{route,forwardPublicMedia} from '../hosting/public-worker.mjs';
const data=Buffer.from('synthetic image bytes');
const hash=createHash('sha256').update(data).digest('hex');
const path='/api/media/projects/'+hash+'.png';
const request=(p=path,options)=>new Request('https://shivpatel.in'+p,options);
const response=(body=data,headers={})=>new Response(body,{headers:{'content-type':'image/png','content-length':String(body.length),...headers}});
test('public project media forwards only fixed path and verifies exact bytes',async()=>{
 const r=await forwardPublicMedia(request(path+'?url=https://example.com',{headers:{cookie:'session=private',authorization:'Bearer private'}}),async(url,opts)=>{
  assert.equal(url,'https://studio.shivpatel.in'+path);
  assert.equal(opts.redirect,'manual');
  assert.deepEqual(opts.headers,{accept:'image/png'});
  return response(data,{'set-cookie':'private=1'});
 });
 assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),data);
 assert.equal(r.headers.has('set-cookie'),false);assert.match(r.headers.get('cache-control'),/immutable/);
});
test('private categories, invalid hashes, traversal and write methods are blocked',async()=>{
 for(const p of ['/api/media/photos/'+hash+'.png','/api/media/projects/test.png','/api/media/projects/'+hash+'.svg','/api/admin/project-media/'+hash+'.png','/api/media/projects/%2e%2e/photos/'+hash+'.png']){
  assert.equal((await forwardPublicMedia(request(p),()=>assert.fail('forwarded'))).status,404);
 }
 assert.equal(route(request(path,{method:'POST'})),'blocked');
});
test('missing local configuration fails closed for media',async()=>{
 assert.equal((await worker.fetch(request(),{},{})).status,503);
});
test('missing files remain 404 and are not cached',async()=>{
 const r=await forwardPublicMedia(request(),async()=>new Response('missing',{status:404}));
 assert.equal(r.status,404);assert.equal(r.headers.get('cache-control'),'no-store');
});
test('redirects, wrong MIME, wrong size, altered bytes and outages fail closed',async()=>{
 for(const f of [async()=>Response.redirect('https://example.com'),async()=>response(data,{'content-type':'text/html'}),async()=>response(data,{'content-length':'4000001'}),async()=>response(Buffer.from('altered bytes')),async()=>{throw Error('offline')}]) {
  const r=await forwardPublicMedia(request(),f);assert.equal(r.status,503);assert.equal(r.headers.get('cache-control'),'no-store');
 }
});

test('tunnel media without content-length is accepted only after bounded digest verification',async()=>{
 const r=await forwardPublicMedia(request(),async()=>new Response(data,{headers:{'content-type':'image/png'}}));
 assert.equal(r.status,200);assert.equal(r.headers.get('content-length'),String(data.length));assert.deepEqual(Buffer.from(await r.arrayBuffer()),data);
 for(const bytes of [Buffer.from('altered'),Buffer.alloc(4000001),Buffer.alloc(0)]){
  const rejected=await forwardPublicMedia(request(),async()=>new Response(bytes,{headers:{'content-type':'image/png'}}));
  assert.equal(rejected.status,503);
 }
});
