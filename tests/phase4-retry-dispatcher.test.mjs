import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchReviewedRetries} from '../lib/automation-retry-dispatcher.mjs';
const env={AUTOMATION_RETRY_DISPATCH_ENABLED:'1',MIGRATION_READ_ONLY:'0'};
const row={id:1,version:3,workflow_id:'fixture',integration:'github',operation:'inspect',retry_count:1,max_retries:3,correlation_id:'fixture',idempotency_key:'digest'};
test('disabled and read-only dispatcher never query or send',async()=>{
 for(const e of [{},{...env,MIGRATION_READ_ONLY:'1'}])assert.equal((await dispatchReviewedRetries({env:e,run:()=>assert.fail()})).enabled,false);
});
test('claim before dispatch and record verified completion',async()=>{
 const calls=[];
 const result=await dispatchReviewedRetries({env,handlers:new Map([['fixture:github:inspect',async c=>{calls.push('handler');assert.equal(c.version,4);return {verified:true,status:'succeeded'}}]]),run:async(sql)=>{calls.push(sql);return sql.startsWith('SELECT')?[row]:{affectedRows:1}},record:async e=>{calls.push(e);}});
 assert.equal(result.completed,1);assert.match(calls[1],/COALESCE\(f.failures,0\)<5/);assert.equal(calls[2],'handler');assert.equal(calls[3].status,'succeeded');
});
test('unregistered and unsafe operations never dispatch',async()=>{
 const result=await dispatchReviewedRetries({env,run:async()=>[row,{...row,operation:'publish'}],handlers:new Map([['fixture:github:publish',()=>assert.fail()]])});
 assert.equal(result.claimed,0);assert.equal(result.skipped,2);
});
test('concurrent claim loser never sends',async()=>{
 const result=await dispatchReviewedRetries({env,run:async sql=>sql.startsWith('SELECT')?[row]:{affectedRows:0},handlers:new Map([['fixture:github:inspect',()=>assert.fail()]])});
 assert.equal(result.claimed,0);
});
test('ambiguous provider outcome is held, never auto-requeued',async()=>{
 let event;
 const result=await dispatchReviewedRetries({env,run:async sql=>sql.startsWith('SELECT')?[row]:{affectedRows:1},handlers:new Map([['fixture:github:inspect',async()=>{throw new Error('timeout')}]]),record:async e=>{event=e}});
 assert.equal(result.held,1);assert.equal(event.status,'uncertain');
});
