import test from 'node:test';
import assert from 'node:assert/strict';
import {executeWorkflow} from '../lib/workspace-workflows.mjs';
import {recordExecution} from '../lib/automation-executions.mjs';
const requestId='12345678-1234-4234-8234-123456789abc';
const env={AUTOMATION_TRACKING_ENABLED:'1',WORKSPACE_N8N_WORKFLOWS:JSON.stringify([{id:'fixture',name:'Synthetic workflow',url:'https://n8n.shivpatel.in/webhook/synthetic',key:'x'.repeat(32)}])};
const begin=async()=>({id:1,version:1,correlation_id:requestId,duplicate:false});
const run=async()=>({affectedRows:1});
test('provider receives current version and acknowledgement does not advance it',async()=>{
 const events=[];
 const result=await executeWorkflow(1,'fixture',{requestId},{env,run,begin,record:async event=>events.push(event),send:async(url,options)=>{
  assert.equal(events.length,1);assert.equal(events[0].status,'running');
  const payload=JSON.parse(options.body);assert.equal(payload.tracking_version,2);assert.equal(payload.tracking_id,'1');
  return new Response(null,{status:202});
 }});
 assert.equal(result.state,'accepted');assert.equal(events.length,1);
});
test('lost acknowledgement preserves provider progress after optimistic conflict',async()=>{
 const events=[];
 const result=await executeWorkflow(1,'fixture',{requestId},{env,run,begin,record:async event=>{events.push(event);if(events.length===2)throw Object.assign(new Error('advanced'),{status:409});},send:async()=>{throw new Error('lost acknowledgement');}});
 assert.equal(result.state,'uncertain');assert.equal(events[1].version,2);assert.equal(events[1].status,'uncertain');
});
test('callback response carries next version',async()=>{
 assert.deepEqual(await recordExecution({id:'1',version:2,status:'running'},async()=>({affectedRows:1})),{ok:true,version:3});
});
