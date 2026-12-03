import {HttpError} from './db.mjs';
import {jobId} from './gaming-v71.mjs';
export const criteria=['opening_hook','entertainment','narrative_context','payoff','gameplay_visibility','streamer_reaction','overall_quality'];
const SHA=/^[a-f0-9]{64}$/;
export function calibrationView(snapshot,submissions){
 const data=snapshot?.automations?.gaming_v71?.calibration;
 if(!data||!SHA.test(data.dataset_id)||!submissions.some(r=>r.request_id===data.job_id))return null;
 return {dataset_id:data.dataset_id,job_id:data.job_id,criteria,scope:'calibration-only',examples:data.examples.filter(r=>SHA.test(r.asset_sha256)).map(r=>({
  id:r.id,asset_sha256:r.asset_sha256,duration_ms:r.duration_ms,proposed_stratum:r.proposed_stratum,
  ground_truth_scope:r.ground_truth_scope,existing_feedback:r.existing_feedback,
  reviews:(r.reviews??[]).map(x=>({review_id:x.review_id,scores:x.scores})),
  preview:'/api/admin/gaming-calibration/'+data.dataset_id+'/'+r.asset_sha256}))};
}
export async function submitCalibration(owner,input,{submissions,snapshot,send=fetch,env=process.env}){
 const data=calibrationView(snapshot,submissions),source=submissions.find(r=>r.request_id===data?.job_id);
 if(!data||input?.dataset_id!==data.dataset_id||!data.examples.some(r=>r.asset_sha256===input.asset_sha256)||!jobId(input.review_id))throw new HttpError(422,'Choose an existing calibration example.');
 if(Object.keys(input).sort().join(',')!=='asset_sha256,dataset_id,review_id,scores'||!input.scores||Object.keys(input.scores).sort().join(',')!==[...criteria].sort().join(',')||criteria.some(k=>!Number.isInteger(input.scores[k])||input.scores[k]<0||input.scores[k]>100))throw new HttpError(422,'Rate all seven criteria from 0 to 100.');
 const key=env.STUDIO_N8N_WEBHOOK_KEY;
 if(!key||key.length<32||/[\r\n]/.test(key))throw new HttpError(503,'Calibration connection unavailable.');
 const response=await send('https://n8n.shivpatel.in/webhook/shiv-gaming-v71',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({request_id:data.job_id,video_id:source.video_id,action:'calibrate',rights_confirmed:true,review:input})});
 const receipt=response.ok?await response.json():null;
 if(receipt?.status!=='ACCEPTED'||receipt.request_id!==data.job_id||receipt.video_id!==source.video_id||receipt.review_id!==input.review_id||receipt.production_approval!==false)throw new HttpError(503,'The review was not confirmed. Retry the same review.');
 return {review_id:receipt.review_id,status:'SAVED',production_approval:false};
}
export async function calibrationMedia({dataset,asset,range,head=false,submissions,snapshot,send=fetch,now=Date.now()}){
 const data=snapshot?.automations?.gaming_v71?.calibration;
 if(!SHA.test(dataset)||!SHA.test(asset)||data?.dataset_id!==dataset||!submissions.some(r=>r.request_id===data.job_id))throw new HttpError(404,'Calibration media not found.');
 const row=data.examples.find(r=>r.asset_sha256===asset);
 if(!row||row.url_expires_unix*1000<=now)throw new HttpError(503,'Calibration connection is refreshing.');
 let url;try{url=new URL(row.media_url);}catch{throw new HttpError(503,'Calibration connection unavailable.');}
 if(url.origin!=='https://media.shivpatel.in'||url.pathname!=='/v7-assets/calibration/'+asset+'/video.mp4'||Number(url.searchParams.get('exp'))*1000<=now)throw new HttpError(503,'Calibration connection unavailable.');
 if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))throw new HttpError(416,'Unsupported byte range.');
 const result=await send(url,{method:head?'HEAD':'GET',redirect:'error',cache:'no-store',headers:{'User-Agent':'ShivControlRoom/1.0',...(range?{Range:range}:{})},signal:AbortSignal.timeout(120000)});
 if(![200,206,416].includes(result.status))throw new HttpError(503,'Calibration media unavailable.');
 const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 for(const name of ['content-type','content-length','content-range','accept-ranges'])if(result.headers.has(name))headers.set(name,result.headers.get(name));
 return new Response(head?null:result.body,{status:result.status,headers});
}
