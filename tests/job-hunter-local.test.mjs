import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalJobHunter,localJobHunterEnabled} from '../lib/job-hunter-local.mjs';
import {jobHunterConfigured,ingestJobs} from '../lib/job-hunter.mjs';

const id='11111111-1111-4111-8111-111111111111';
test('local storage opt-in is PostgreSQL-only; disabled PG never uses external storage',async t=>{
  assert.equal(localJobHunterEnabled({DB_DIALECT:'mysql',JOB_HUNTER_LOCAL:'1'}),false);
  assert.equal(jobHunterConfigured({DB_DIALECT:'postgres',SUPABASE_URL:'https://example.invalid',SUPABASE_SECRET_KEY:'test'}),false);
  assert.equal(jobHunterConfigured({DB_DIALECT:'postgres',JOB_HUNTER_LOCAL:'1'}),true);
  const keys=['DB_DIALECT','JOB_HUNTER_LOCAL','SHIV_JOB_API_TOKEN'];
  const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  t.after(()=>{for(const k of keys)before[k]===undefined?delete process.env[k]:process.env[k]=before[k]});
  process.env.DB_DIALECT='postgres';delete process.env.JOB_HUNTER_LOCAL;
  process.env.SHIV_JOB_API_TOKEN='x'.repeat(32);
  t.mock.method(globalThis,'fetch',()=>{throw Error('External fallback forbidden')});
  const response=await ingestJobs(new Request('https://example.invalid/ingest',{method:'POST',headers:{authorization:'Bearer '+process.env.SHIV_JOB_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({jobs:[{source:'manual',title:'Test',url:'https://example.invalid/job'}]})}));
  assert.equal(response.status,503);
  assert.match(await response.text(),/Local Job Hunter storage is not enabled/);
  assert.equal(globalThis.fetch.mock.callCount(),0);
});
test('mutations use bound data, enforce writable guard, and map foreign-key errors',async()=>{
  const calls=[];
  const adapter=createLocalJobHunter({run:async(sql,values)=>{calls.push({sql,values});return [{id}]},writable:()=>{}});
  const payload=[{title:"' OR 1=1 --",url_hash:'a'.repeat(64)}];
  assert.deepEqual(await adapter.ingest(payload),[{id}]);
  assert.match(calls[0].sql,/ON CONFLICT\(url_hash\) DO NOTHING/);
  assert.ok(!calls[0].sql.includes(payload[0].title));
  assert.deepEqual(JSON.parse(calls[0].values[0]),payload);
  const readonly=createLocalJobHunter({run:()=>assert.fail('No query permitted'),writable:()=>{throw Error('read-only')}});
  assert.throws(()=>readonly.ingest(payload),/read-only/);
  const bad=createLocalJobHunter({writable:()=>{},run:async()=>{throw Object.assign(Error('private'),{code:'23503'})}});
  await assert.rejects(bad.task({job_id:id}),e=>e.status===404);
});
test('pagination returns exact count even for an empty page and binds all filters',async()=>{
  let call;
  const adapter=createLocalJobHunter({run:async(sql,values)=>{call={sql,values};return [{total:'123',jobs:[]}]}});
  const result=await adapter.list({page:20,limit:10,source:'manual',status:'scored',search:"a'b",sMin:50,sMax:80});
  assert.deepEqual(result,{configured:true,jobs:[],total:123,page:20,limit:10});
  assert.deepEqual(call.values,['manual','scored',"a'b",50,80,10,190]);
  assert.ok(!call.sql.includes("a'b"));
  assert.match(call.sql,/s.score>=\$4 AND s.score<=\$5/);
});
test('reminders lock stored jobs and insert in one transaction',async()=>{
  const conn={};const calls=[];
  const adapter=createLocalJobHunter({writable:()=>{},atomic:fn=>fn(conn),run:async(sql,values,c)=>{
    assert.equal(c,conn);calls.push({sql,values});
    return calls.length===1?[{id,status:'applied',applied_at:'2020-01-01T00:00:00Z',follow_up_completed:false}]:[{id}];
  }});
  assert.deepEqual(await adapter.reminders([{job_id:id}]),[{id}]);
  assert.match(calls[0].sql,/FOR UPDATE/);
  assert.match(calls[1].sql,/DO NOTHING RETURNING id/);
  assert.deepEqual(calls[1].values,[[id]]);
});
test('recovery excludes completed drafts before applying limit; stats use numeric counts',async()=>{
  const calls=[];const adapter=createLocalJobHunter({run:async(sql,values)=>{calls.push({sql,values});return sql.includes('dashboard_stats')?[{total:'2',sources:{manual:2}}]:[]}});
  assert.deepEqual(await adapter.recovery('resume'),[]);
  assert.match(calls[0].sql,/NOT EXISTS.*d.kind=\$1/);
  assert.deepEqual(calls[0].values,['resume']);
  assert.deepEqual(await adapter.stats(),{configured:true,total:2,sources:{manual:2}});
});
