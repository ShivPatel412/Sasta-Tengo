import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareJob} from '../lib/job-hunter-actions.mjs';
import {nextJobStep,draftText} from '../lib/job-hunter-view.mjs';
import {updateJobStatus} from '../lib/job-hunter.mjs';

const id='11111111-1111-4111-8111-111111111111';
const job={id,title:'Developer',company:'Company',description:'Stored description',url:'https://example.com/job',source:'manual',location:'India',published_at:null,private_note:'Never send',drafts:[{content:'Do not send'}]};
const env={SHIV_JOB_API_TOKEN:'x'.repeat(32)};
const read=async()=>({configured:true,job});

test('preparation accepts only four explicit actions and sends canonical stored job data',async()=>{
 for(const skill of ['score','resume','application','interview']) {
  let request;
  const result=await prepareJob({job_id:id,skill},{env,read,send:async(url,options)=>{
   request={url,options,body:JSON.parse(options.body)};return Response.json({saved:true,job_id:id,skill});
  }});
  assert.equal(result.success,true);assert.equal(result.review_required,true);
  assert.equal(request.url,'https://n8n.shivpatel.in/webhook/shiv-job-hunter-dashboard-actions-v1');
  assert.equal(request.options.redirect,'error');assert.equal(request.options.headers.Authorization,`Bearer ${env.SHIV_JOB_API_TOKEN}`);
  assert.equal(request.body.job.description,'Stored description');assert.equal(request.body.job.private_note,undefined);assert.equal(request.body.job.drafts,undefined);
 }
 for(const skill of ['send','apply','discover','help','__proto__'])await assert.rejects(prepareJob({job_id:id,skill},{env,read}));
 await assert.rejects(prepareJob({job_id:id,skill:'score',job:{description:'forged'}},{env,read}));
});

test('preparation fails before dispatch for missing configuration or missing jobs',async()=>{
 const send=()=>{throw new Error('must not dispatch');};
 await assert.rejects(prepareJob({job_id:id,skill:'score'},{env:{},read,send}),/not connected/);
 await assert.rejects(prepareJob({job_id:id,skill:'score'},{env,read:async()=>({configured:false}),send}),/storage/);
 await assert.rejects(prepareJob({job_id:id,skill:'score'},{env,read:async()=>({configured:true,job:null}),send}),/not found/);
});

test('a queued, empty, failed, or mismatched response never becomes preparation success',async()=>{
 for(const response of [()=>Response.json({queued:true}),()=>Response.json({saved:true,job_id:id,skill:'resume'}),()=>Response.json({saved:true,job_id:'different',skill:'score'}),()=>new Response('upstream error',{status:502}),()=>new Response('not JSON')]) {
  await assert.rejects(prepareJob({job_id:id,skill:'score'},{env,read,send:async()=>response()}),/did not finish/);
 }
 let count=0;
 await assert.rejects(prepareJob({job_id:id,skill:'score'},{env,read,send:async()=>{count++;throw new Error('timeout');}}),/may still be saving/);
 assert.equal(count,1,'uncertain outcomes must not automatically retry');
});

test('next step follows saved job evidence and documents export without JSON syntax',()=>{
 assert.equal(nextJobStep({}).skill,'score');
 assert.equal(nextJobStep({scores:[{score:0}]}).skill,'resume');
 assert.equal(nextJobStep({scores:[{score:70}],drafts:[{kind:'resume'}]}).skill,'application');
 assert.equal(nextJobStep({scores:[{score:70}],drafts:[{kind:'resume'},{kind:'application'}]}).tab,'Documents');
 const text=draftText({kind:'application',content:{screening_answers:[{question:'Location?',draft:'India',requires_confirmation:true}],review_required:true}});
 assert.match(text,/Location\?/);assert.match(text,/India/);assert.match(text,/Yes/);assert.doesNotMatch(text,/[{}\[\]]/);
});

test('status updates report missing jobs and reject invalid or future application dates',async t=>{
 const before={SUPABASE_URL:process.env.SUPABASE_URL,SUPABASE_SECRET_KEY:process.env.SUPABASE_SECRET_KEY};
 process.env.SUPABASE_URL='https://fixture.supabase.co';process.env.SUPABASE_SECRET_KEY='fixture-key';
 t.after(()=>{for(const [key,value]of Object.entries(before))value===undefined?delete process.env[key]:process.env[key]=value;});
 t.mock.method(globalThis,'fetch',async()=>Response.json([]));
 await assert.rejects(updateJobStatus(id,'approved'),/not found/);
 for(const applied_at of ['garbage','1','2099-01-01T12:00:00Z'])await assert.rejects(updateJobStatus(id,'applied',{applied_at}),/valid application date/);
});
