import {gamingWorkspace} from './gaming-v71.mjs';
import {gamingV7} from './gaming-v7.mjs';
const nonnegative=value=>Number.isFinite(value)&&value>=0?value:null;
export function gamingBackendStatus(snapshot,submissions,now=Date.now()){
 const workspace=gamingWorkspace(snapshot,submissions,now);
 const production=gamingV7(snapshot?.automations?.gaming_v7,now);
 return {
  online:workspace.online,updated:workspace.updated,
  intake:{configured:!!process.env.STUDIO_N8N_WEBHOOK_KEY,endpoint:'/api/admin/funny-reels',dispatch_enabled:false},
  resources:workspace.health,
  jobs:workspace.jobs.map(job=>({
   id:job.id,video_id:job.video_id,title:job.title,state:job.state,stage:job.stage,
   execution_id:job.execution_id,started:job.started,updated:job.updated,duration_ms:job.duration_ms,
   attempts:job.attempts,stages:job.stages,metrics:job.metrics,private_reels:job.private_reels,
   failure:job.code?{code:job.code,message:'Review the existing private worker receipt before acting.'}:null,
   retry:{eligible:workspace.online&&job.actions.includes('retry'),automatic:false,manual_review_required:true},
   quality_status:production?.jobs.find(p=>p.id===job.id)?.quality_status??'NOT_REPORTED'
  })),
  framing:{endpoint:'/api/admin/gaming-v7/framing',approval_required:true},
  production:production?{
   fresh:production.fresh,counts:production.counts,publishing:production.publishing,
   jobs:production.jobs.map(job=>({
    id:job.id,status:job.status,stage:job.stage,completed_frames:nonnegative(job.completed_frames),
    expected_frames:nonnegative(job.expected_frames),quality_status:job.quality_status,
    editorial_status:job.editorial_status,staging_status:job.staging_status,
    failure:job.error?'WORKER_REPORTED_FAILURE':null
   }))
  }:null,
  publication_enabled:false,worker_actions_executed:false
 };
}
