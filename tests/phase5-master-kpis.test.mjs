import test from 'node:test';
import assert from 'node:assert/strict';
import {masterKpis,validCount,gamingKpi} from '../lib/master-kpis.mjs';
test('counts distinguish zero from unavailable and malformed values',()=>{
 assert.equal(validCount(0),0);assert.equal(validCount('3'),3);
 for(const v of [null,undefined,'',false,-1,NaN,1.5])assert.equal(validCount(v),null);
});
test('KPI queries isolate failures, scope tasks to owner and keep ideas planned',async()=>{
 const result=await masterKpis(42,async(sql,params)=>{
  if(sql.includes('FROM projects'))return [{projects:3,experience:2}];
  if(sql.includes('FROM contacts'))throw Error('unavailable');
  if(sql.includes('next_workspace_tasks')){assert.deepEqual(params,[42]);return [{total:4,open:0}];}
  return [{total:0,failed:0}];
 });
 const m=Object.fromEntries(result.metrics.map(m=>[m.id,m]));
 assert.equal(m.projects.value,3);assert.equal(m.crm.value,null);assert.equal(m.tasks.value,0);
 assert.equal(m.automation.value,0);assert.equal(m.ideas.state,'planned');
});
test('gaming KPI only counts current fresh reported jobs',()=>{
 assert.equal(gamingKpi({production:{fresh:false,jobs:[]}}).value,null);
 assert.equal(gamingKpi({production:{fresh:true,jobs:[]}}).value,0);
});
