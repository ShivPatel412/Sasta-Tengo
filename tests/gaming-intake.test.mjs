import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingSubmissions,submitGamingVideo} from '../lib/gaming-intake.mjs';
import {gamingWorkspace} from '../lib/gaming-v71.mjs';

const id='8a550c03-baa9-4b46-919d-2b99c2af2345';
const input={request_id:id,youtube_url:'https://youtu.be/V7fixture01',rights_confirmed:true};
const env={STUDIO_N8N_WEBHOOK_KEY:'k'.repeat(32)};
const row={request_id:id,video_id:'V7fixture01',state:'V71_PENDING'};
const receipt={...row,status:'ACCEPTED',execution_id:'12345'};
function db(item=row){
  const calls=[];
  return {calls,run:async(sql,args)=>{calls.push([sql,args]);return sql.startsWith('SELECT')?(item?[item]:[]):{affectedRows:1};}};
}
test('only the retained V7.1 controller receives validated private intake',async()=>{
  const {run,calls}=db();
  const result=await submitGamingVideo(5,input,{env,run,send:async(url,options)=>{
    assert.equal(url,'https://n8n.shivpatel.in/webhook/shiv-gaming-v71');
    assert.equal(options.redirect,'error');
    assert.deepEqual(JSON.parse(options.body),{request_id:id,video_id:'V7fixture01',action:'start',rights_confirmed:true,caption_mode:'automatic'});
    return Response.json(receipt);
  }});
  assert.equal(result.execution_id,'12345');
  assert.match(calls.at(-1)[0],/V71_ACCEPTED/);
  assert.equal(calls.at(-1)[1][0],5);
});
test('unconfirmed or mismatched receipts stay pending',async()=>{
  for(const reply of [{...receipt,execution_id:42},{...receipt,video_id:'V7fixture02'}]){
    const {run,calls}=db();
    await assert.rejects(submitGamingVideo(5,input,{env,run,send:()=>Response.json(reply)}),{status:503});
    assert.doesNotMatch(calls.at(-1)[0],/SET state='V71_ACCEPTED'/);
  }
});
test('duplicates, invalid actions and owner mismatches never dispatch',async()=>{
  const send=()=>assert.fail('Should not dispatch');
  assert.equal((await submitGamingVideo(5,input,{env,run:db({...row,state:'V71_ACCEPTED'}).run,send})).duplicate,true);
  await assert.rejects(submitGamingVideo(5,{action:'publish',request_id:id},{env,run:db().run,send}),{status:422});
  await assert.rejects(submitGamingVideo(5,{action:'cancel',request_id:id},{env,run:db(null).run,send}),{status:404});
});
test('old intake rows and unscoped snapshots are excluded',async()=>{
  await gamingSubmissions(5,async(sql,args)=>{
    assert.match(sql,/V71_PENDING/);
    assert.doesNotMatch(sql,/ALREADY_IN_QUEUE|QUEUE_SUBMITTING/);
    assert.deepEqual(args,[5]);
  });
  const now=Date.now();
  const view=gamingWorkspace({updated_at:new Date(now).toISOString(),automations:{gaming_v71:{
    schema:'v7-dashboard-feed-v1',jobs:[{id,video_id:'V7fixture02',state:'RUNNING',metrics:{rendered:0}}]
  }}},[row],now);
  assert.equal(view.jobs[0].state,'CONFIRMATION_PENDING');
  assert.equal(view.jobs[0].stages.instagram,'DISABLED');
  assert.equal(view.counts.rendered,null);
});
test('matching verified worker hold and exact counts reach the owner',()=>{
  const now=Date.now();
  const view=gamingWorkspace({updated_at:new Date(now).toISOString(),automations:{gaming_v71:{
    schema:'v7-dashboard-feed-v1',jobs:[{id,video_id:row.video_id,state:'HOLD',stage:'selection',
      execution_id:'12345',stages:{selection:'HOLD',youtube:'COMPLETED'},metrics:{rendered:0},reason:'Independent evidence required'}]
  }}},[row],now);
  assert.equal(view.jobs[0].reason,'Independent evidence required');
  assert.equal(view.jobs[0].execution_id,'12345');
  assert.equal(view.jobs[0].stages.youtube,'DISABLED');
  assert.equal(view.counts.rendered,0);
});

test('caption preference reaches the backend and unsafe preferences never dispatch',async()=>{
  for(const caption_mode of ['automatic','full','selective','none']){
    await submitGamingVideo(5,{...input,caption_mode},{env,run:db().run,send:async(url,options)=>{
      assert.equal(JSON.parse(options.body).caption_mode,caption_mode);
      return Response.json(receipt);
    }});
  }
  await assert.rejects(submitGamingVideo(5,{...input,caption_mode:'none;id'},
    {env,run:()=>assert.fail('invalid mode reached storage'),send:()=>assert.fail('invalid mode dispatched')}),{status:422});
});

test('caption resolution and fallback reason come from the exact worker job',()=>{
  const now=Date.now();
  const view=gamingWorkspace({updated_at:new Date(now).toISOString(),automations:{gaming_v71:{
    schema:'v7-dashboard-feed-v1',jobs:[{id,video_id:row.video_id,state:'HOLD',stage:'layout',
      caption_preference:'automatic',caption_mode:'none',caption_fallback_reason:'FULL_AND_SELECTIVE_UNVERIFIED',
      caption_generation_status:'RESOLVED_BY_AUTHORIZED_FALLBACK',stages:{captions:'RESOLVED_FALLBACK'}}]
  }}},[row],now).jobs[0];
  assert.equal(view.caption_mode,'none');
  assert.equal(view.caption_fallback_reason,'FULL_AND_SELECTIVE_UNVERIFIED');
  assert.equal(view.stages.captions,'RESOLVED_FALLBACK');
});

const fresh='5b550c03-baa9-4b46-919d-2b99c2af2345';
const cancelled=async()=>({id,video_id:row.video_id,state:'CANCELLED'});
test('fresh submission replaces a cancelled request identity with an owner-scoped compare-and-swap',async()=>{
 const {run,calls}=db({...row,state:'V71_ACCEPTED'});
 const result=await submitGamingVideo(5,{...input,request_id:fresh},{run,env,workerState:cancelled,send:async(url,options)=>{
  const body=JSON.parse(options.body);assert.equal(body.request_id,fresh);
  return Response.json({...receipt,request_id:fresh});
 }});
 assert.equal(result.request_id,fresh);
 const renewed=calls.find(([sql])=>sql.includes('SET request_id='));
 assert.match(renewed[0],/owner_id=\?/);
 assert.deepEqual(renewed[1],[fresh,5,id,row.video_id,'V71_ACCEPTED']);
});
test('replayed cancelled request cannot restart or dispatch',async()=>{
 await assert.rejects(submitGamingVideo(5,input,{run:db({...row,state:'V71_ACCEPTED'}).run,env,workerState:cancelled,send:()=>assert.fail('replay dispatched')}),{status:409});
});
test('concurrent source change prevents duplicate restart dispatch',async()=>{
 const {run}=db({...row,state:'V71_ACCEPTED'});
 await assert.rejects(submitGamingVideo(5,{...input,request_id:fresh},{env,workerState:cancelled,run:(sql,args)=>sql.includes('SET request_id=')?{affectedRows:0}:run(sql,args),send:()=>assert.fail('racing request dispatched')}),{status:409});
});
test('unbound worker status does not replace a live request',async()=>{
 const result=await submitGamingVideo(5,{...input,request_id:fresh},{env,run:db({...row,state:'V71_ACCEPTED'}).run,workerState:async()=>({id:fresh,video_id:row.video_id,state:'CANCELLED'}),send:()=>assert.fail('unbound status dispatched')});
 assert.equal(result.request_id,id);assert.equal(result.duplicate,true);
});
