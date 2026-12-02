import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingSubmissions,submitGamingVideo} from '../lib/gaming-intake.mjs';

const input={request_id:'12345678-1234-4234-8234-123456789abc',youtube_url:'https://youtu.be/V7fixture01',rights_confirmed:true};
const env={STUDIO_N8N_WEBHOOK_KEY:'fixture-'.repeat(5)};

test('submits only to the queue and requires a matching acknowledgement',async()=>{
  for (const [status,id,expected] of [['queued','V7fixture01','QUEUED'],['existing','V7fixture01','ALREADY_IN_QUEUE'],['unavailable','V7fixture01','QUEUE_UNAVAILABLE'],['queued','abcdefghijk','QUEUE_UNCERTAIN']]) {
    const writes=[];
    const result=await submitGamingVideo(5,input,{env,run:async(sql,args)=>{writes.push(args);return {affectedRows:1};},send:async(url,options)=>{
      assert.equal(new URL(url).pathname,'/webhook/shiv-gaming-queue-v1');
      assert.equal(options.headers.Authorization,'Bearer '+env.STUDIO_N8N_WEBHOOK_KEY);
      assert.deepEqual(JSON.parse(options.body),{youtube_url:'https://www.youtube.com/watch?v=V7fixture01',rights_confirmed:true,request_id:input.request_id});
      return Response.json({status,video_id:id});
    }});
    assert.equal(result.state,expected);
    assert.deepEqual(writes.at(-1),[expected,input.request_id,5]);
  }
});

test('blocks concurrent and ambiguous resubmissions while allowing a read failure to be retried',async()=>{
  for(const state of ['QUEUE_SUBMITTING','QUEUE_UNCERTAIN','QUEUE_UNAVAILABLE']) {
    let sent=0;
    const result=await submitGamingVideo(5,input,{env,run:async(sql)=>sql.startsWith('SELECT')?[{request_id:input.request_id,video_id:'V7fixture01',state}]:{affectedRows:Number(sql.startsWith('UPDATE')&&state==='QUEUE_UNAVAILABLE')},send:async()=>{
      sent++;
      throw new Error('Lost receipt');
    }});
    assert.equal(sent,state==='QUEUE_UNAVAILABLE'?1:0);
    assert.equal(result.state,sent?'QUEUE_UNCERTAIN':state);
  }
  await gamingSubmissions(5,async(sql,args)=>{
    assert.match(sql,/WHERE owner_id=\?/);
    assert.deepEqual(args,[5]);
    return [];
  });
});
