import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {v7Source,saveV7Intake,v7Requests} from '../lib/v7-intake.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const input={request_id:id,youtube_url:'https://youtu.be/ipZCIW7DNJo',rights_confirmed:true};

test('V7 normalizes approved YouTube identities and rejects unsafe sources',()=>{
  for(const youtube_url of ['https://youtu.be/ipZCIW7DNJo','https://youtube.com/live/ipZCIW7DNJo','https://youtube.com/watch?v=ipZCIW7DNJo']){
    assert.equal(v7Source({...input,youtube_url}).video_id,'ipZCIW7DNJo');
  }
  for(const youtube_url of ['http://youtu.be/ipZCIW7DNJo','https://user@youtu.be/ipZCIW7DNJo','https://attacker.invalid/watch?v=ipZCIW7DNJo','https://youtube.com/watch?v=ipZCIW7DNJo&v=abcdefghijk']){
    assert.throws(()=>v7Source({...input,youtube_url}));
  }
});
test('V7 requires rights and has no clip limit or publication input',()=>{
  for(const extra of [{rights_confirmed:false},{max_clips:10},{auto_publish:true},{mode:'mock'}]){
    assert.throws(()=>v7Source({...input,...extra}));
  }
  assert.equal(v7Source(input).max_clips,undefined);
});
test('V7 intake writes only the isolated waiting ledger and never dispatches',async()=>{
  const calls=[];
  const result=await saveV7Intake(7,input,{run:async(sql,values)=>{calls.push({sql,values});return {affectedRows:1};}});
  assert.equal(result.state,'WAITING_ANALYSIS_AUTHORIZATION');
  assert.equal(result.automatic_processing,false);
  assert.equal(result.public_release_enabled,false);
  assert.equal(calls.length,1);
  assert.match(calls[0].sql,/next_v7_source_requests/);
  assert.equal(calls[0].values[1],7);
});
test('V7 source duplicate reuses existing receipt and a conflicting request fails',async()=>{
  const run=async(sql)=>sql.startsWith('INSERT')?{affectedRows:0}:[{request_id:id,video_id:'ipZCIW7DNJo',state:'WAITING_ANALYSIS_AUTHORIZATION'}];
  assert.equal((await saveV7Intake(7,input,{run})).duplicate,true);
  await assert.rejects(saveV7Intake(7,{...input,youtube_url:'https://youtu.be/abcdefghijk'},{run}),/another source/);
});
test('V7 request ownership is enforced on lookup and conflict',async()=>{
  const queries=[];
  await v7Requests(7,{run:async(sql,values)=>{queries.push({sql,values});return [];}});
  assert.match(queries[0].sql,/WHERE owner_id=\?/);
  assert.deepEqual(queries[0].values,[7]);
  await assert.rejects(saveV7Intake(7,input,{run:async(sql)=>sql.startsWith('INSERT')?{affectedRows:0}:[]}),/already in use/);
});
test('V7 route retains authenticated same-origin writable guards and standalone form uses JSON API',async()=>{
  const route=await readFile(new URL('../app/api/admin/gaming-v7/intake/route.js',import.meta.url),'utf8');
  assert.ok(route.indexOf('await admin()')<route.indexOf('await saveV7Intake'));
  for(const text of ['sameOrigin(request)','assertWritable()','await rateLimit(request','body(request,4096)'])assert.ok(route.includes(text));
  const form=await readFile(new URL('../app/dashboard/[[...path]]/gaming-v7-intake.jsx',import.meta.url),'utf8');
  assert.ok(form.includes("adminApi('gaming-v7/intake',jsonRequest('POST'"));
  assert.ok(!form.includes('max_clips'));
});
