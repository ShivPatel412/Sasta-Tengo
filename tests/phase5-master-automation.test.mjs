import test from 'node:test';
import assert from 'node:assert/strict';
import {automationSummary,masterAutomationOverview} from '../lib/master-automation-overview.mjs';
test('success rate excludes unresolved and cancelled executions; empty rate is unknown',()=>{
 const row={total:10,queued:2,running:1,succeeded:3,failed:1,uncertain:2,cancelled:1,average_duration_ms:'1234.4'};
 assert.equal(automationSummary(row).successRate,75);assert.equal(automationSummary(row).averageDurationMs,1234);
 assert.equal(automationSummary({...row,succeeded:0,failed:0}).successRate,null);
 assert.equal(automationSummary(null),null);
});
test('automation overview redacts private execution fields and isolates source failures',async()=>{
 const result=await masterAutomationOverview(new URLSearchParams('status=failed&integration=github'),async(sql,args)=>{
  if(sql.includes('AVG('))throw Error('private database failure');
  if(sql.includes('COUNT(*) total'))return [{total:1}];
  if(sql.includes('SELECT *')){assert.deepEqual(args,['github','failed',10,0]);return [{id:1,workflow_name:'Fixture',integration:'github',status:'failed',operation:'discover',error_code:'TIMEOUT',retry_count:0,max_retries:3,idempotency_key:'private-hash',correlation_id:'private-correlation',duration_ms:500}];}
  return [];
 });
 assert.equal(result.availability.summary,'unavailable');assert.equal(result.history.data[0].retryEligible,true);
 assert.equal(result.history.data[0].durationMs,500);assert.equal(result.dispatchEnabled,false);
 assert.ok(!JSON.stringify(result).includes('private-'));
});
