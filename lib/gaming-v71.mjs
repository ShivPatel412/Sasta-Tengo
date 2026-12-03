export const jobId = value => typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const executionId = value => typeof value==='string' && /^\d{1,18}$/.test(value);
import {captionModes,selectedCaptionMode,captionReason} from './gaming-caption-mode.mjs';
import {privateReels} from './private-reel-view.mjs';
export const stages = {
  intake:'Source intake',download:'Download',verification:'Source verification',transcription:'Transcription',
  analysis:'Local AI analysis',selection:'Highlight selection',captions:'Caption generation',layout:'Layout and crop',
  render:'Rendering',covers:'Covers and metadata',quality:'Independent quality verification',repair:'Automatic repair',
  approval:'Machine approval',distribution:'Distribution queue',instagram:'Instagram',youtube:'YouTube',completion:'Completion'
};
const states = ['WAITING','QUEUED','RUNNING','COMPLETED','PAUSED','CHECKPOINTED','RETRYING','FAILED','HOLD','REJECTED','SKIPPED','RESOLVED_FALLBACK','CANCELLED','DISABLED','CONFIRMATION_PENDING'];
const count = value => Number.isSafeInteger(value) && value>=0 ? value : null;
const code = value => typeof value==='string' && /^[A-Z][A-Z_0-9]{1,63}$/.test(value) ? value : null;
const safeLabel = value => typeof value==='string' ? value.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200) || null : null;
const date = value => typeof value==='string' && Number.isFinite(Date.parse(value)) ? value : null;
export function gamingWorkspace(snapshot,submissions,now=Date.now()) {
  const feed=snapshot?.automations?.gaming_v71;
  const ready=feed?.schema==='v7-dashboard-feed-v1' && Array.isArray(feed.jobs);
  const updated=date(snapshot?.updated_at);
  const online=ready && updated!==null && Math.abs(now-Date.parse(updated))<120000;
  const jobs=submissions.filter(row=>jobId(row.request_id)&&/^[\w-]{11}$/.test(row.video_id)).map(row=>{
    const found=ready ? feed.jobs.find(job=>job?.id===row.request_id&&job.video_id===row.video_id) : null;
    const state=states.includes(found?.state) ? found.state : 'CONFIRMATION_PENDING';
    return {id:row.request_id,video_id:row.video_id,state,title:safeLabel(found?.title),private_reels:privateReels(found),
      audio_repair_attempts:count(found?.audio_repair_attempts)<=3?count(found?.audio_repair_attempts):null,
      audio_repair_status:code(found?.audio_repair_status),
      audio_blockers:Array.isArray(found?.audio_blockers)?found.audio_blockers.slice(0,10).map(code).filter(Boolean):[],
      caption_preference:Object.hasOwn(captionModes,found?.caption_preference)?found.caption_preference:null,
      caption_mode:selectedCaptionMode(found?.caption_mode),
      caption_fallback_reason:captionReason(found?.caption_fallback_reason),
      caption_generation_status:found?.caption_generation_status==='RESOLVED_BY_AUTHORIZED_FALLBACK'?'RESOLVED_BY_AUTHORIZED_FALLBACK':null,
      stage:Object.hasOwn(stages,found?.stage)?found.stage:'intake',
      execution_id:executionId(found?.execution_id)?found.execution_id:null,
      updated:date(found?.updated),started:date(found?.started),duration_ms:count(found?.duration_ms),attempts:count(found?.attempts),recovery_attempts:count(found?.recovery_attempts),
      stages:Object.fromEntries(Object.keys(stages).map(stage=>[stage,['instagram','youtube'].includes(stage)?'DISABLED':
        states.includes(found?.stages?.[stage])?found.stages[stage]:'WAITING'])),
      metrics:Object.fromEntries(['segments_planned','segments_complete','segments_failed','segments_reused','analysis_planned',
        'analysis_complete','highlights','rendered','approved','downloaded_this_run',
        'quality_visual_batches_completed','quality_visual_batches_planned'].map(key=>[key,count(found?.metrics?.[key])])),
      code:code(found?.code),
      reason:typeof found?.reason==='string'?found.reason.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,260):null,
      actions:online && Array.isArray(found?.actions) ? ['pause','resume','retry','cancel'].filter(action=>found.actions.includes(action)) : []
    };
  });
  const total=key=>online && jobs.length && jobs.every(job=>job.metrics[key]!==null)
    ? jobs.reduce((sum,job)=>sum+job.metrics[key],0) : null;
  const counts=states=>online?jobs.filter(job=>states.includes(job.state)).length:null;
  const n8nUpdated=date(snapshot?.source_updated_at?.n8n);
  const n8n=n8nUpdated!==null && Math.abs(now-Date.parse(n8nUpdated))<120000;
  const hardware=Object.fromEntries(['ram_total','ram_used','gpu_percent','gpu_used_mib','gpu_total_mib']
    .map(key=>[key,online?count(feed.health?.[key]):null]));
  return {online,updated,jobs,health:{n8n,docker:Array.isArray(snapshot?.services) && snapshot.services.length>0,
    disk:count(snapshot?.storage?.wsl_virtual_free),...hardware},counts:{
    active:counts(['QUEUED','RUNNING','CHECKPOINTED','RETRYING']),completed:counts(['COMPLETED']),held:counts(['FAILED','HOLD','REJECTED']),
    highlights:total('highlights'),rendered:total('rendered'),approved:total('approved')
  }};
}
