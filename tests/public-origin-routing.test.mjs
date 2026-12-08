import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{forwardPublicApi} from '../hosting/public-worker.mjs';
test('fixed origin preserves encoded paths and query, strips credentials',async()=>{
 const r=await forwardPublicApi(new Request('https://shivpatel.in/api/v1/projects/category/Web%20Design?x=1',{headers:{cookie:'private=1',authorization:'Bearer private','x-forwarded-for':'fake'}}),async(url,opts)=>{
  assert.equal(url,'https://studio.shivpatel.in/api/v1/projects/category/Web%20Design?x=1');
  assert.equal(opts.headers.has('cookie'),false);
  assert.equal(opts.headers.has('authorization'),false);
  assert.equal(opts.headers.has('x-forwarded-for'),false);
  assert.equal(opts.redirect,'manual');
  return Response.json([],{headers:{'set-cookie':'private=1'}});
 });
 assert.equal(r.status,200);assert.equal(r.headers.has('set-cookie'),false);
});
test('only approved public mutations forward unchanged body',async()=>{
 const r=await forwardPublicApi(new Request('https://shivpatel.in/api/v1/contacts',{method:'POST',body:'{"fixture":true}',headers:{'content-type':'application/json'}}),async(url,opts)=>{
  assert.equal(opts.method,'POST');
  assert.equal(await new Response(opts.body).text(),'{"fixture":true}');
  return Response.json({ok:true},{status:201});
 });
 assert.equal(r.status,201);
});
test('private paths and unexpected methods never reach origin',async()=>{
 for(const path of ['/api/admin/projects','/api/v1/contacts','/api/v1/projects/../../admin/projects']){
  const r=await forwardPublicApi(new Request('https://shivpatel.in'+path),()=>assert.fail('forwarded'));
  assert.equal(r.status,404);
 }
});
test('origin outage and redirect fail closed',async()=>{
 for(const fetcher of [async()=>{throw Error('offline')},async()=>Response.redirect('https://example.com')]){
  const r=await forwardPublicApi(new Request('https://shivpatel.in/api/v1/projects'),fetcher);
  assert.equal(r.status,503);
 }
});
test('local-only worker blocks private API and has no legacy scheduled handler',async()=>{
 assert.equal((await worker.fetch(new Request('https://shivpatel.in/api/admin/projects'),{PUBLIC_API_MODE:'local'},{})).status,404);
 assert.equal(worker.scheduled,undefined);
 assert.equal((await worker.fetch(new Request('https://shivpatel.in/api/v1/projects'),{PUBLIC_API_MODE:'local'},{})).status,503);
});
