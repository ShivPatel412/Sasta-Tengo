import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {callbackEvent} from '../lib/n8n-callback-contract.mjs';
import {reviewedRetryHandlers,createRetryRunner} from '../lib/automation-retry-runner.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const tracking={tracking_id:'1',tracking_version:2,correlation_id:id,requestId:id};
test('n8n callbacks preserve tracking version and distinguish uncertain outcomes',()=>{
 assert.deepEqual(callbackEvent(tracking,'101','verified_success'),{id:'1',version:2,status:'succeeded',execution_id:'101'});
 assert.equal(callbackEvent(tracking,'101','queued').status,'uncertain');
 assert.throws(()=>callbackEvent({...tracking,requestId:'bad'},'101','verified_success'));
});
test('inactive n8n fixture has fixed callback destination and no embedded credentials',async()=>{
 const w=JSON.parse(await readFile(new URL('../control-room/automation-callback/workflow.fixture.json',import.meta.url)));
 assert.equal(w.active,false);assert.equal(w.nodes[0].parameters.authentication,'headerAuth');
 assert.equal(w.nodes[2].parameters.url,'https://studio.shivpatel.in/api/jobs/automation-events');
 assert.equal(w.nodes[2].credentials,undefined);
});
test('retry registry only registers reviewed discovery handler',async()=>{
 const h=reviewedRetryHandlers({discover:async()=>({verified:true,status:'succeeded'})});
 assert.deepEqual([...h.keys()],['github-public-discovery:github:discover']);
 assert.equal((await h.values().next().value({})).status,'succeeded');
});
test('runner is disabled by default and never overlaps or runs after stop',async()=>{
 const disabled=createRetryRunner({env:{},dispatch:()=>assert.fail()});assert.equal(disabled.start(),false);assert.equal((await disabled.tick()).skipped,true);
 let release;const wait=new Promise(r=>release=r);let count=0;
 const runner=createRetryRunner({env:{AUTOMATION_RETRY_DISPATCH_ENABLED:'1',MIGRATION_READ_ONLY:'0'},handlers:new Map([['fixture',()=>{}]]),dispatch:async()=>{count++;await wait;return {claimed:1}}});
 const first=runner.tick();assert.equal((await runner.tick()).skipped,true);release();await first;runner.stop();assert.equal((await runner.tick()).skipped,true);assert.equal(count,1);
});
