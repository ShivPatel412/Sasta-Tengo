import test from 'node:test';
import assert from 'node:assert/strict';
import {retryDecision,historyFilters,executionEvent,beginExecution,recordExecution} from '../lib/automation-executions.mjs';
test('non-idempotent and ambiguous operations never get automatic retry',()=>{
 for(const operation of ['publish','email','submit','render','prepare','workflow'])
  assert.equal(retryDecision({operation,status:'failed',error_code:'TIMEOUT'}).eligible,false);
 assert.equal(retryDecision({operation:'inspect',status:'uncertain',error_code:'TIMEOUT'}).eligible,false);
 assert.equal(retryDecision({operation:'inspect',status:'failed',error_code:'CONNECTION',retry_count:3}).eligible,false);
 assert.equal(retryDecision({operation:'inspect',status:'failed',error_code:'CONNECTION'}).automatic,false);
});
test('history is bounded and filters use placeholders',()=>{
 assert.equal(historyFilters(new URLSearchParams('limit=1000')).limit,100);
 assert.throws(()=>historyFilters(new URLSearchParams('status=\x27 OR 1=1')));
 assert.equal(historyFilters(new URLSearchParams('integration=gaming')).where,' WHERE integration=?');
});
test('event input rejects arbitrary provider errors and stale event update',async()=>{
 assert.equal(executionEvent.safeParse({id:'1',version:1,status:'failed',error_code:'password=secret'}).success,false);
 await assert.rejects(recordExecution({id:'1',version:1,status:'succeeded'},async()=>({affectedRows:0})),{status:409});
});
test('execution uniqueness is integration and workflow scoped',async()=>{
 const calls=[];
 const row=await beginExecution({workflow_id:'fixture',workflow_name:'Synthetic',integration:'github',operation:'inspect',idempotency_key:'revision'},async(sql,values)=>{calls.push([sql,values]);return sql.startsWith('INSERT')?{affectedRows:0}:[{id:1}]});
 assert.equal(row.duplicate,true);assert.match(calls[0][1][4],/^[a-f0-9]{64}$/);
});
