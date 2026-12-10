import test from 'node:test';
import assert from 'node:assert/strict';
import {retryDecision,recordExecution} from '../lib/automation-executions.mjs';
test('reviewed retry backoff is bounded and callback cannot bypass availability guard',async()=>{
 assert.equal(retryDecision({operation:'inspect',status:'failed',error_code:'TIMEOUT',retry_count:2}).delay_ms,4000);
 let sql;
 await recordExecution({id:'1',version:1,status:'running'},async(statement)=>{sql=statement;return {affectedRows:1}});
 assert.match(sql,/available_at<=UTC_TIMESTAMP/);
});
test('publishing, email, submissions and unknown outcomes remain manual',()=>{
 for(const operation of ['publish','email','submit'])assert.equal(retryDecision({operation,status:'failed',error_code:'CONNECTION'}).eligible,false);
 assert.equal(retryDecision({operation:'score',status:'uncertain',error_code:'TIMEOUT'}).eligible,false);
});
