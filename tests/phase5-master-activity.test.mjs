import test from 'node:test';
import assert from 'node:assert/strict';
import {masterActivity} from '../lib/master-activity.mjs';
test('activity is bounded, ordered, owner-scoped and omits raw CRM data',async()=>{
 const calls=[];
 const result=await masterActivity(42,async(sql,params)=>{calls.push({sql,params});return [{id:'1',title:'Example',at:'2026-12-09 05:00:00',email:'private@example.invalid',status:'failed'}];});
 assert.equal(calls.length,7);assert.ok(calls.every(c=>c.sql.includes('LIMIT 12')));
 assert.equal(calls.filter(c=>c.params[0]===42).length,2);
 assert.equal(result.events.length,7);assert.equal(result.events[0].at,'2026-12-09T05:00:00.000Z');
 assert.ok(!JSON.stringify(result).includes('private@example.invalid'));
 assert.equal(result.availability.ideas,'planned');
});
test('partial source failures are not empty successful sources and invalid records are excluded',async()=>{
 const result=await masterActivity(42,async(sql)=>{if(sql.includes('FROM projects'))throw Error('secret');return [{id:'../bad',at:'2026-12-09T05:00:00Z'},{id:'1',at:null}];});
 assert.equal(result.availability.projects,'unavailable');assert.equal(result.events.length,0);
 assert.ok(!JSON.stringify(result).includes('secret'));
});
