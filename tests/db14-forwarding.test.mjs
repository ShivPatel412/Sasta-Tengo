import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{forwardPublicApi} from '../hosting/public-worker.mjs';
test('DB14 cross-site writes never contact origin',async()=>{
 let calls=0;const origin=async()=>{calls++;return Response.json({})};
 for(const headers of [{origin:'https://attacker.invalid'},{'sec-fetch-site':'cross-site'}]){
  const response=await forwardPublicApi(new Request('https://shivpatel.in/api/v1/contacts',{method:'POST',body:'{}',headers}),origin);
  assert.equal(response.status,403);
 }
 assert.equal(calls,0);
});
test('DB14 same-origin public POST preserves origin and strips credentials',async()=>{
 const request=new Request('https://shivpatel.in/api/v1/contacts',{method:'POST',body:'{}',headers:{origin:'https://shivpatel.in',cookie:'synthetic=1',authorization:'synthetic'}});
 const response=await forwardPublicApi(request,async(url,options)=>{
  assert.equal(options.headers.get('origin'),'https://shivpatel.in');
  assert.equal(options.headers.get('cookie'),null);
  assert.equal(options.headers.get('authorization'),null);
  return Response.json({});
 });
 assert.equal(response.status,200);
});
test('DB14 dashboard redirect clears development ports',async()=>{
 const response=await worker.fetch(new Request('http://127.0.0.1:18991/dashboard/projects'),{},{});
 assert.equal(response.headers.get('location'),'https://studio.shivpatel.in/dashboard/projects');
});
