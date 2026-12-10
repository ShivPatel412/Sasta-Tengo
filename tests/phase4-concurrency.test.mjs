import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseErrorCode} from '../lib/db.mjs';
import {executionHistory} from '../lib/automation-executions.mjs';
test('known driver pool exhaustion is classified without exposing messages',()=>{
 assert.equal(databaseErrorCode(new Error('Queue limit reached.')),'DB_QUEUE_FULL');
 assert.equal(databaseErrorCode(new Error('No connections available.')),'DB_POOL_UNAVAILABLE');
 assert.equal(databaseErrorCode(new Error('private connection details')),undefined);
});
test('history queries do not fan out concurrently',async()=>{
 let active=0,peak=0;
 const result=await executionHistory(new URLSearchParams('limit=10'),async sql=>{
  active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));active--;
  return sql.includes('COUNT(*)')?[{total:0}]:[];
 });
 assert.equal(peak,1);assert.equal(result.total,0);
});
