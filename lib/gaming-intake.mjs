import {HttpError,query} from './db.mjs';
import {v7Source} from './v7-intake.mjs';

const endpoint = 'https://n8n.shivpatel.in/webhook/shiv-gaming-queue-v1';

export async function submitGamingVideo(owner,input,{run=query,send=fetch,env=process.env}={}) {
  const source=v7Source(input);
  const key=env.STUDIO_N8N_WEBHOOK_KEY;
  if (!key || key.length<32 || /[\r\n]/.test(key)) throw new HttpError(503,'Gaming queue connection unavailable.');
  const insert=await run("INSERT IGNORE INTO next_v7_source_requests (request_id,owner_id,video_id,source_url,rights_confirmed,state,created_at) VALUES (?,?,?,?,1,'QUEUE_SUBMITTING',UTC_TIMESTAMP())",
    [source.request_id,owner,source.video_id,source.source_url]);
  if (!insert.affectedRows) {
    const rows=await run('SELECT request_id,video_id,state FROM next_v7_source_requests WHERE owner_id=? AND (request_id=? OR video_id=?)',[owner,source.request_id,source.video_id]);
    if (rows.some(row=>row.request_id===source.request_id && row.video_id!==source.video_id)) throw new HttpError(409,'This request ID belongs to another video.');
    const existing=rows.find(row=>row.video_id===source.video_id);
    if (!existing) throw new HttpError(409,'This request ID is already in use.');
    const claim=await run("UPDATE next_v7_source_requests SET state='QUEUE_SUBMITTING' WHERE request_id=? AND owner_id=? AND state IN ('WAITING_ANALYSIS_AUTHORIZATION','QUEUE_UNAVAILABLE')",[existing.request_id,owner]);
    if (!claim.affectedRows) return {state:existing.state,duplicate:true};
    source.request_id=existing.request_id;
  }
  let state='QUEUE_UNCERTAIN';
  try {
    const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({youtube_url:source.source_url,rights_confirmed:true,request_id:source.request_id})});
    if (response.ok) {
      const receipt=await response.json();
      if (receipt.video_id===source.video_id && receipt.status==='queued') state='QUEUED';
      if (receipt.video_id===source.video_id && receipt.status==='existing') state='ALREADY_IN_QUEUE';
      if (receipt.video_id===source.video_id && receipt.status==='unavailable') state='QUEUE_UNAVAILABLE';
    } else if ([401,403,404,405].includes(response.status)) state='QUEUE_UNAVAILABLE';
  } catch { /* The queue may have accepted a timed-out request. */ }
  await run('UPDATE next_v7_source_requests SET state=? WHERE request_id=? AND owner_id=?',[state,source.request_id,owner]);
  return {state,duplicate:false};
}

export function gamingSubmissions(owner,run=query) {
  return run("SELECT request_id,video_id,state,created_at FROM next_v7_source_requests WHERE owner_id=? AND state IN ('QUEUED','QUEUE_SUBMITTING','QUEUE_UNCERTAIN','QUEUE_UNAVAILABLE') ORDER BY created_at,request_id LIMIT 100",[owner]);
}
