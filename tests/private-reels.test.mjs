import test from 'node:test';
import assert from 'node:assert/strict';
import {privateMedia} from '../lib/private-reels.mjs';
import {privateReels} from '../lib/private-reel-view.mjs';
const asset='a'.repeat(64),jobId='8a550c03-baa9-4b46-919d-2b99c2af2345';
const reel={asset_sha256:asset,approved:false,published:false,duration_ms:58000,width:1080,height:1920,fps:60,
 caption_mode:'none',qa_status:'INDEPENDENT_QA_PENDING',url_expires_unix:Math.floor(Date.now()/1000)+120,
 media_urls:{'video.mp4':'https://media.shivpatel.in/v7-assets/private/'+asset+'/video.mp4?exp='+String(Math.floor(Date.now()/1000)+120)+'&sig=test'}};
const raw={id:jobId,video_id:'FjmYmD4hGfY',private_reels:[reel]};
const input={jobId,asset,kind:'video.mp4',submissions:[{request_id:jobId,video_id:raw.video_id}],snapshot:{automations:{gaming_v71:{jobs:[raw]}}}};
test('private media forwards ranges only after job ownership and streams downloads',async()=>{
 const response=await privateMedia({...input,range:'bytes=0-3',download:true,send:async(url,options)=>{
  assert.equal(options.headers.Range,'bytes=0-3');assert.equal(options.redirect,'error');
  return new Response(new Uint8Array([1,2,3,4]),{status:206,headers:{'Content-Range':'bytes 0-3/20','Accept-Ranges':'bytes'}});
 }});
 assert.equal(response.status,206);assert.match(response.headers.get('Content-Disposition'),/attachment/);
 assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[1,2,3,4]);
});
test('other owners, expired URLs and poisoned origins never fetch',async()=>{
 const send=()=>assert.fail('unauthorized fetch');
 await assert.rejects(privateMedia({...input,submissions:[],send}),{status:404});
 const clone=structuredClone(input);clone.snapshot.automations.gaming_v71.jobs[0].private_reels[0].url_expires_unix=1;
 await assert.rejects(privateMedia({...clone,send}),{status:503});
 const poison=structuredClone(input);poison.snapshot.automations.gaming_v71.jobs[0].private_reels[0].media_urls['video.mp4']='http://127.0.0.1/internal';
 await assert.rejects(privateMedia({...poison,send}),{status:503});
});
test('private cards expose no signed URLs, filesystem paths or approval',()=>{
 const output=privateReels(raw)[0];assert.equal(output.render_status,'PRIVATE_RENDERED');
 assert.equal(output.approved,false);assert.match(output.preview,/^\/api\/admin\//);
 assert.doesNotMatch(JSON.stringify(output),/sig=|media_urls|\/home\//);
});
