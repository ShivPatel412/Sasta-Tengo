import test from 'node:test';
import assert from 'node:assert/strict';
import {executionHistory} from '../lib/automation-executions.mjs';
test('history pagination keeps row fetch bounded and returns total independently',async()=>{
 const calls=[];
 const result=await executionHistory(new URLSearchParams('page=2&limit=10'),async(sql,values)=>{
  calls.push([sql,values]);return sql.includes('COUNT(*)')?[{total:15}]:[];
 });
 assert.equal(result.total,15);assert.deepEqual(calls[1][1],[10,10]);
});
