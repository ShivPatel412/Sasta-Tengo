import test from 'node:test';
import assert from 'node:assert/strict';
import {canonical,digest,cleanDossier,decision,publicDossier} from '../lib/v7-framing.mjs';
function fixture(){
 const f={source_sha256:'a'.repeat(64),gameplay_crop:[804,0,866,1080],facecam_required:true,facecam_regions:[{side:'left',source_box:[0,500,400,500]}]};
 const a={id:'existing',framing:f,framing_sha256:digest(f),render_supported:true,warnings:[]};
 const samples=['opening','setup','payoff','ending'].map((label,i)=>({label,at_ms:10000+i*10000,source_asset:{asset_id:'e'.repeat(64),sha256:'e'.repeat(64)},preview_assets:{existing:{asset_id:'f'.repeat(64),sha256:'f'.repeat(64)}}}));
 const d={schema:'v7-candidate-framing-draft-v1',mode:'real',source_sha256:f.source_sha256,candidate_id:'one',revision_id:'rev1',revision_digest:'b'.repeat(64),timeline_sha256:'c'.repeat(64),preview_evidence_sha256:digest(samples),interval:{start_ms:10000,end_ms:60000},source_dimensions:[1920,1080],alternatives:[a],samples,quality_score:90,confidence:.9,status:'PENDING_REVIEW',production_allowed:false,continuous_visibility_proven:false,mandatory_checks:Object.fromEntries(['source_verified','timeline_verified','previews_complete','preview_hashes_verified','framing_geometry_valid','facecam_sampled_visible'].map(k=>[k,true]))};
 const head={revision_id:'rev1',revision_digest:d.revision_digest,status:'APPROVED_FOR_PRODUCTION'};
 const input={source_sha256:d.source_sha256,candidate_id:d.candidate_id,revision_id:d.revision_id,revision_digest:d.revision_digest,dossier_digest:digest(d),expected_event_sequence:0,idempotency_key:'12345678-1234-1234-1234-123456789012',status:'APPROVED',notes:'isolated protocol fixture',alternative_id:'existing',full_interval_reviewed:true};
 return {d,head,input};
}
test('complete source-bound dossier accepted without granting production',()=>{const {d}=fixture();assert.equal(cleanDossier(d).production_allowed,false);});
test('mock dossiers rejected',()=>{const {d}=fixture();d.mode='mock';assert.throws(()=>cleanDossier(d));});
test('wrong preview and framing digests rejected',()=>{const {d}=fixture();d.preview_evidence_sha256='0'.repeat(64);assert.throws(()=>cleanDossier(d));const x=fixture().d;x.alternatives[0].framing.gameplay_crop[0]++;assert.throws(()=>cleanDossier(x));});
test('approval requires authenticated admin',()=>{const {d,head,input}=fixture();assert.throws(()=>decision(d,head,null,{id:'x',role:'viewer'},input));});
test('approval binds interval and preserves other gates',()=>{const {d,head,input}=fixture();const e=decision(d,head,null,{id:'admin',role:'admin'},input);assert.deepEqual(e.reviewed_interval,d.interval);assert.equal(e.full_interval_reviewed,true);assert.equal(e.public_publishing_authorized,false);assert.equal(e.editorial_approval_granted,false);});
test('stale revision and concurrent decision rejected',()=>{const {d,head,input}=fixture();assert.throws(()=>decision(d,{...head,revision_digest:'0'.repeat(64)},null,{id:'admin',role:'admin'},input));assert.throws(()=>decision(d,head,{sequence:4},{id:'admin',role:'admin'},input));});
test('missing full-interval acknowledgement blocks approval',()=>{const {d,head,input}=fixture();input.full_interval_reviewed=false;assert.throws(()=>decision(d,head,null,{id:'admin',role:'admin'},input));});
test('missing checks or draft reconciliation blocks approval',()=>{const {d,head,input}=fixture();assert.throws(()=>decision(d,{...head,status:'DRAFT_REVIEW_REQUIRED'},null,{id:'admin',role:'admin'},input));d.mandatory_checks.previews_complete=false;input.dossier_digest=digest(d);assert.throws(()=>decision(d,head,null,{id:'admin',role:'admin'},input));});
test('revocation creates new event without editorial grant',()=>{const {d,head,input}=fixture();const previous=decision(d,head,null,{id:'admin',role:'admin'},input);input.status='REVOKED';input.expected_event_sequence=2;const e=decision(d,head,{...previous,sequence:2},{id:'admin',role:'admin'},input);assert.equal(e.previous_event_id,previous.event_id);assert.equal(e.status,'REVOKED');});
test('changed draft derives stale state',()=>{const {d,head}=fixture();assert.equal(publicDossier(d,{...head,revision_digest:'0'.repeat(64)},null).current_status,'STALE');});
test('canonical geometry is deterministic',()=>{assert.equal(canonical({b:1,a:[2,true]}),'{"a": [2, true], "b": 1}');});


import {gamingV7} from '../lib/gaming-v7.mjs';
test('recovery counters preserve partial reviews and revoked decisions',()=>{
 const source='a'.repeat(64),data=gamingV7({schema:'v7-production-progress-v1',updated_utc:new Date().toISOString(),jobs:[],upstream:{source_sha256:source},recovery:{schema:'v7-recovery-progress-v1',source_sha256:source,R4:{total:59,attempted:5,accepted:5,pending:54,unresolved:0,invalid:0},R5:{status:'NOT_SELECTED',approved_candidates:0},R6:{mirror_status:'CURRENT',decisions:{REVOKED:1}}}});
 assert.equal(data.recovery.R4.pending,54);assert.equal(data.recovery.framing.REVOKED,1);assert.equal(data.recovery.R5,'NOT_SELECTED');assert.equal(data.public_release_enabled,false);
});
test('wrong-source recovery and invalid counters do not imply completion',()=>{
 const source='a'.repeat(64),input={schema:'v7-production-progress-v1',updated_utc:new Date().toISOString(),jobs:[],upstream:{source_sha256:source},recovery:{schema:'v7-recovery-progress-v1',source_sha256:'b'.repeat(64),R4:{pending:-1}}};
 assert.equal(gamingV7(input).recovery,null);input.recovery.source_sha256=source;assert.equal(gamingV7(input).recovery.R4.pending,null);
});
