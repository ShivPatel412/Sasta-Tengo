import {gamingWorkerState} from './gaming-worker-state.mjs';
import {HttpError,query} from './db.mjs';
import {affectedCount,dialectSql,isPg} from './dialect-sql.mjs';
import {v7Source} from './v7-intake.mjs';
import {executionId,jobId} from './gaming-v71.mjs';
import {captionModes} from './gaming-caption-mode.mjs';

const endpoint = 'https://n8n.shivpatel.in/webhook/shiv-gaming-v71';
const actions = new Set(['pause','resume','retry','cancel']);

export async function submitGamingVideo(owner,input,{run=query,send=fetch,env=process.env,workerState=gamingWorkerState}={}) {
  const action=input?.action;
  const {caption_mode,...sourceInput}=input??{};
  const preference=caption_mode??'automatic';
  if(!action&&!Object.hasOwn(captionModes,preference))throw new HttpError(422,'Choose a supported caption mode.');
  const source=action ? input : v7Source(sourceInput);
  if (!action) source.request_id=source.request_id.toLowerCase();
  if (action && (!actions.has(action) || Object.keys(input).length!==2 || !jobId(source.request_id))) {
    throw new HttpError(422,'Invalid job action.');
  }
  const key=env.STUDIO_N8N_WEBHOOK_KEY;
  if (!key || key.length<32 || /[\r\n]/.test(key)) throw new HttpError(503,'The V7.1 controller connection is unavailable.');
  const pg=isPg(env);
  if (!action) await run(dialectSql(`INSERT IGNORE INTO next_v7_source_requests
    (request_id,owner_id,video_id,source_url,rights_confirmed,state,created_at)
    VALUES (?,?,?,?,1,'V71_PENDING',UTC_TIMESTAMP())`, `INSERT INTO next_v7_source_requests
    (request_id,owner_id,video_id,source_url,rights_confirmed,state,created_at)
    VALUES ($1,$2,$3,$4,true,'V71_PENDING',CURRENT_TIMESTAMP)
    ON CONFLICT DO NOTHING`, env),
    [source.request_id,owner,source.video_id,source.source_url]);
  const rows=await run(dialectSql(`SELECT request_id,video_id,state FROM next_v7_source_requests
    WHERE owner_id=? AND (request_id=? OR video_id=?)`, `SELECT request_id,video_id,state FROM next_v7_source_requests
    WHERE owner_id=$1 AND (request_id=$2 OR video_id=$3)`, env),
    [owner,source.request_id,action ? null : source.video_id]);
  const matched=rows.find(row=>row.request_id===source.request_id);
  if (!action && matched && matched.video_id!==source.video_id) throw new HttpError(409,'This request ID belongs to another video.');
  let job=action ? matched : rows.find(row=>row.video_id===source.video_id);
  if (!job || (action && job.state!=='V71_ACCEPTED')) throw new HttpError(action?404:409,'This job was not found.');
  if(!action){
    const observed=await workerState(job.request_id,source.video_id);
    if(observed?.state==='CANCELLED'&&observed.id===job.request_id&&observed.video_id===source.video_id){
      if(source.request_id===job.request_id)throw new HttpError(409,'This job was cancelled. Submit the video again as a new request.');
      const changed=await run(dialectSql("UPDATE next_v7_source_requests SET request_id=?,state='V71_PENDING' WHERE owner_id=? AND request_id=? AND video_id=? AND state=?", "UPDATE next_v7_source_requests SET request_id=$1,state='V71_PENDING' WHERE owner_id=$2 AND request_id=$3 AND video_id=$4 AND state=$5 RETURNING request_id", env),[source.request_id,owner,job.request_id,job.video_id,job.state]);
      if(affectedCount(changed,pg)!==1)throw new HttpError(409,'This source changed during submission. Refresh status and retry.');
      job={...job,request_id:source.request_id,state:'V71_PENDING'};
    }
  }
  if (!action && job.state==='V71_ACCEPTED') return {request_id:job.request_id,duplicate:true};
  if (!action) await run(dialectSql("UPDATE next_v7_source_requests SET state='V71_PENDING' WHERE owner_id=? AND request_id=? AND state<>'V71_ACCEPTED'", "UPDATE next_v7_source_requests SET state='V71_PENDING' WHERE owner_id=$1 AND request_id=$2 AND state<>'V71_ACCEPTED'", env),[owner,job.request_id]);
  let receipt;
  try {
    const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({request_id:job.request_id,video_id:job.video_id,action:action||'start',rights_confirmed:true,...(!action?{caption_mode:preference}:{})})});
    if(response.ok) receipt=await response.json();
  } catch { /* The worker may have accepted the idempotent request. */ }
  if(receipt?.request_id!==job.request_id || receipt.video_id!==job.video_id || !executionId(receipt.execution_id)) {
    throw new HttpError(503,'V7.1 intake confirmation is unavailable. Refresh Execution or submit the same link again.');
  }
  if(receipt.status==='CONFLICT') throw new HttpError(409,'The source already belongs to another job, or this action is unavailable in the current state.');
  if(receipt.status!=='ACCEPTED') throw new HttpError(503,'V7.1 intake could not be confirmed.');
  if(!action) await run(dialectSql("UPDATE next_v7_source_requests SET state='V71_ACCEPTED' WHERE owner_id=? AND request_id=?", "UPDATE next_v7_source_requests SET state='V71_ACCEPTED' WHERE owner_id=$1 AND request_id=$2", env),[owner,job.request_id]);
  return {request_id:job.request_id,execution_id:receipt.execution_id,duplicate:receipt.duplicate===true};
}

export function gamingSubmissions(owner,run=query) {
  return run(dialectSql("SELECT request_id,video_id,state,created_at FROM next_v7_source_requests WHERE owner_id=? AND state IN ('V71_PENDING','V71_ACCEPTED') ORDER BY created_at DESC,request_id LIMIT 100", "SELECT request_id,video_id,state,created_at FROM next_v7_source_requests WHERE owner_id=$1 AND state IN ('V71_PENDING','V71_ACCEPTED') ORDER BY created_at DESC,request_id LIMIT 100"),[owner]);
}
