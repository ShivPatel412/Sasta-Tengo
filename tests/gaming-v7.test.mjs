import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingV7} from '../lib/gaming-v7.mjs';

const now=Date.now();
const input={schema:'v7-production-progress-v1',updated_utc:new Date(now).toISOString(),
 jobs:[{id:'a'.repeat(64),mode:'mock',status:'SUCCEEDED',attempts:2,active:false,
 expected_frames:3289,completed_frames:3289,upload_session:'secret',path:'/private/asset'}]};
test('V7 status separates mocks and returns only bounded metadata',()=>{
 const result=gamingV7(input,now);
 assert.equal(result.counts.real.complete,0);
 assert.equal(result.counts.mock.complete,1);
 assert.equal(result.jobs[0].upload_session,undefined);
 assert.equal(result.jobs[0].path,undefined);
 assert.equal(result.public_release_enabled,false);
});
test('V7 status marks stale and rejects malformed feed and IDs',()=>{
 assert.equal(gamingV7(input,now+180000).fresh,false);
 assert.equal(gamingV7({...input,schema:'unexpected'},now),null);
 assert.equal(gamingV7({...input,updated_utc:'invalid'},now),null);
 assert.equal(gamingV7({...input,jobs:[{id:'../private',mode:'real'}]},now).jobs.length,0);
});
test('V7 reports attempted, corrected, unresolved and approved as distinct receipt counts',()=>{
 const data={...input,upstream:{analysis_total:219,analysis_complete:219,reviews_flagged:61,
  reviews_attempted:61,reviews_corrected:13,reviews_unresolved:48,context_proposals:131,
  approved_candidates:null,export_gate:'WAITING_EXPORT'},
  publishing:{real:{instagram:{DRAFT:1,upload_session:'secret'},youtube:{PROCESSING:2}}},
  candidate_import:{status:'WAITING_EXPORT',handoff:'/private/receipt'}};
 const result=gamingV7(data,now);
 assert.equal(result.upstream.reviews_attempted,61);
 assert.equal(result.upstream.reviews_corrected,13);
 assert.equal(result.upstream.reviews_unresolved,48);
 assert.equal(result.upstream.approved_candidates,null);
 assert.equal(result.publishing.real.youtube.PROCESSING,2);
 assert.equal(result.publishing.real.instagram.upload_session,undefined);
 assert.equal(result.candidate_import.handoff,undefined);
 assert.deepEqual(gamingV7(result,now),result);
});
test('V7 retains cancellation and exact QA lifecycle while ignoring invalid counts',()=>{
 const result=gamingV7({...input, jobs:[{...input.jobs[0],status:'CANCELLED',
  stage:'production_qa_started',quality_status:'NOT_REPORTED'}],
  upstream:{reviews_attempted:-1,approved_candidates:1.5}},now);
 assert.equal(result.jobs[0].status,'CANCELLED');
 assert.equal(result.jobs[0].stage,'production_qa_started');
 assert.equal(result.upstream.reviews_attempted,null);
 assert.equal(result.upstream.approved_candidates,null);
 assert.equal(result.counts.mock.complete,0);
});


test('V7 summary totals remain accurate beyond the bounded visible job list',()=>{
 const jobs=Array.from({length:201},(_,index)=>({...input.jobs[0],id:index.toString(16).padStart(64,'0')}));
 const result=gamingV7({...input,jobs,counts:{mock:{total:201,complete:201},real:{total:0,complete:0}}},now);
 assert.equal(result.jobs.length,200);
 assert.equal(result.counts.mock.total,201);
 assert.equal(result.counts.mock.complete,201);
});

test('V7 exposes measured audiovisual windows without inventing an emotional scoring percentage',()=>{
 const result=gamingV7({...input,upstream:{analysis_windows_complete:38,
  analysis_windows_review_required:1,analysis_windows_invalid:0,emotional_analysis_status:'REVIEW_REQUIRED'}},now);
 assert.equal(result.upstream.analysis_windows_complete,38);
 assert.equal(result.upstream.analysis_windows_review_required,1);
 assert.equal(result.upstream.emotional_analysis_status,'REVIEW_REQUIRED');
 assert.equal(result.upstream.emotional_analysis_percentage,undefined);
 assert.deepEqual(gamingV7(result,now),result);
});


test('V7 reports current proposal scoring separately from final approval and correction repairs',()=>{
 const result=gamingV7({...input,jobs:[{...input.jobs[0],status:'REJECTED',corrective_repairs:2,
  stage:'audio_normalization',staging_status:'WAITING_EDITORIAL_APPROVAL'}],upstream:{
  emotional_reviews_total:268,emotional_reviews_complete:69,emotional_reviews_accepted:33,
  emotional_reviews_rejected:36,emotional_reviews_invalid:0,emotional_reviews_pending:199,
  approved_candidates:null}},now);
 assert.equal(result.upstream.emotional_reviews_complete,69);
 assert.equal(result.upstream.approved_candidates,null);
 assert.equal(result.jobs[0].status,'REJECTED');
 assert.equal(result.jobs[0].corrective_repairs,2);
 assert.equal(result.jobs[0].stage,'audio_normalization');
 assert.equal(result.jobs[0].staging_status,'WAITING_EDITORIAL_APPROVAL');
 assert.deepEqual(gamingV7(result,now),result);
});


test('V7 optional renderer diagnostics remain bounded and distinct from quality approval',()=>{
 const result=gamingV7({...input,jobs:[{...input.jobs[0],requested_renderer:'auto',actual_renderer:'hyperframes',
  stage:'composition_frame',composition_completed_frames:120,composition_fps:12.5,encoding_progress:0,
  fallback_status:'NOT_NEEDED',quality_status:'NOT_REPORTED',composition_path:'/private/project'}]},now);
 const job=result.jobs[0];
 assert.equal(job.requested_renderer,'auto');assert.equal(job.actual_renderer,'hyperframes');
 assert.equal(job.composition_completed_frames,120);assert.equal(job.composition_fps,12.5);
 assert.equal(job.encoding_progress,0);assert.equal(job.quality_status,'NOT_REPORTED');
 assert.equal(job.composition_path,undefined);assert.deepEqual(gamingV7(result,now),result);
});
test('V7 reports fallback without accepting arbitrary diagnostics or invalid FPS',()=>{
 const job=gamingV7({...input,jobs:[{...input.jobs[0],requested_renderer:'hyperframes',actual_renderer:'ffmpeg',
  stage:'renderer_fallback',fallback_status:'SUCCEEDED',fallback_reason:'BROWSER_CRASH',
  composition_fps:Infinity,encoding_progress:2}]},now).jobs[0];
 assert.equal(job.fallback_reason,'BROWSER_CRASH');assert.equal(job.actual_renderer,'ffmpeg');
 assert.equal(job.fallback_status,'SUCCEEDED');assert.equal(job.composition_fps,null);assert.equal(job.encoding_progress,null);
 const unsafe=gamingV7({...input,jobs:[{...input.jobs[0],fallback_reason:'/private/token'}]},now).jobs[0];
 assert.equal(unsafe.fallback_reason,null);
});
