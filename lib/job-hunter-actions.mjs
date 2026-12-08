import {limitedText} from './github-import.mjs';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {beginExecution,recordExecution} from './automation-executions.mjs';
import {HttpError} from './db.mjs';
import {getDashboardJobDetails} from './job-hunter.mjs';

const inputSchema=z.object({job_id:z.uuid(),skill:z.enum(['score','resume','application','interview'])}).strict();
const endpoint='https://n8n.shivpatel.in/webhook/shiv-job-hunter-dashboard-actions-v1';
const labels={score:'Match analysis',resume:'CV draft',application:'Application draft',interview:'Interview preparation'};

// Only explicit preparation actions are supported. No sending or submission path exists.
export async function prepareJob(input,{env=process.env,send=fetch,read=getDashboardJobDetails}={}) {
  const {job_id,skill}=inputSchema.parse(input);
  if(!env.SHIV_JOB_API_TOKEN || env.SHIV_JOB_API_TOKEN.length<32)throw new HttpError(503,'Job preparation is not connected');
  const {configured,job}=await read(job_id);
  if(!configured)throw new HttpError(503,'Job storage is not connected');
  if(!job)throw new HttpError(404,'Job not found');
  // Never accept job descriptions, profiles, workflow IDs or destinations from the browser.
  const payload={skill,job:Object.fromEntries(['id','title','company','description','url','location','source','published_at'].map(key=>[key,job[key]]))};
  let execution;
  if(env.AUTOMATION_TRACKING_ENABLED==='1'){
    const key=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    execution=await beginExecution({workflow_id:'job-hunter-dashboard',workflow_name:'Job Hunter preparation',integration:'job_hunter',operation:'prepare',idempotency_key:key});
    if(execution.duplicate)throw new HttpError(409,'This preparation was already requested. Review its history before repeating it.');
  }
  let response;
  try {
    response=await send(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${env.SHIV_JOB_API_TOKEN}`},
      body:JSON.stringify({...payload,...(execution?{correlation_id:execution.correlation_id,idempotency_key:execution.idempotency_key}:{})}),redirect:'error',signal:AbortSignal.timeout(120000),cache:'no-store'});
  } catch {
    if(execution)await recordExecution({id:String(execution.id),version:Number(execution.version),status:'uncertain',error_code:'TIMEOUT'});
    throw new HttpError(504,'Preparation could not be confirmed. Refresh the job before trying again; the result may still be saving');
  }
  const result=await limitedText(response,16000).then(JSON.parse).catch(()=>null);
  if(!response.ok || result?.saved!==true || result.job_id!==job_id || result.skill!==skill) {
    if(execution)await recordExecution({id:String(execution.id),version:Number(execution.version),status:'uncertain',error_code:'UPSTREAM_REJECTED'});
    throw new HttpError(502,'Preparation did not finish successfully. Refresh the job and try again');
  }
  if(execution)await recordExecution({id:String(execution.id),version:Number(execution.version),status:'succeeded'});
  return {success:true,saved:true,job_id,skill,review_required:true,message:`${labels[skill]} saved`};
}
