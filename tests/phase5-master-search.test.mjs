import test from 'node:test';
import assert from 'node:assert/strict';
import {searchModules,searchRecords} from '../lib/master-search.mjs';
test('module search excludes retired dashboard sections',()=>{assert.equal(searchModules().length,14);assert.equal(searchModules('idea').length,1);assert.equal(searchModules('server').length,1);assert.equal(searchModules('nonexistent_module_xyz').length,0);assert.equal(searchModules('gaming').length,2);for(const term of ['Automation Center','Personal Roadmap','Business Hub'])assert.deepEqual(searchModules(term),[]);});
test('record search is bounded and tasks scoped to owner',async()=>{
 const calls=[];const rows=await searchRecords(17,'x%_!',async(sql,params)=>{calls.push({sql,params});return [{id:'8',title:'Fixture'},{id:'../bad',title:'Invalid'}];});
 assert.equal(rows.length,3);assert.equal(calls.length,3);assert.ok(calls.every(c=>c.sql.includes('LIMIT 6')));assert.deepEqual(calls[2].params,[17,'%x!%!_!!%','%x!%!_!!%']);assert.equal(rows[2].href,'/dashboard/tasks');
 assert.deepEqual(await searchRecords(17,'x',()=>assert.fail()),[]);
});
