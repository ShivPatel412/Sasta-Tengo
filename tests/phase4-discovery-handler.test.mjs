import test from 'node:test';
import assert from 'node:assert/strict';
import {publicDiscoveryHandler,reviewedRetryHandlers} from '../lib/automation-retry-runner.mjs';
test('reviewed discovery handler invokes only bounded public GitHub GET',async()=>{
 const send=async(url,options)=>{
  assert.equal(url.hostname,'api.github.com');assert.equal(url.pathname,'/users/fixture/repos');
  assert.equal(url.searchParams.get('page'),'1');assert.equal(options.method,undefined);assert.equal(options.redirect,'error');
  return Response.json([{name:'one',owner:{login:'fixture'},private:false},{name:'private',owner:{login:'fixture'},private:true}]);
 };
 const handler=publicDiscoveryHandler({env:{PROJECT_GITHUB_OWNER:'fixture'},send});
 assert.deepEqual(await handler({id:'1',idempotency_key:'digest'}),{verified:true,status:'succeeded',count:1});
 const registry=reviewedRetryHandlers({discover:handler});
 assert.equal((await registry.get('github-public-discovery:github:discover')({id:'1',idempotency_key:'digest'})).status,'succeeded');
});
