import {z} from 'zod';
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
  let response;
  try {
    response=await send(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${env.SHIV_JOB_API_TOKEN}`},
      body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(120000),cache:'no-store'});
  } catch {
    throw new HttpError(504,'Preparation could not be confirmed. Refresh the job before trying again; the result may still be saving');
  }
  const result=await response.json().catch(()=>null);
  if(!response.ok || result?.saved!==true || result.job_id!==job_id || result.skill!==skill) {
    throw new HttpError(502,'Preparation did not finish successfully. Refresh the job and try again');
  }
  return {success:true,saved:true,job_id,skill,review_required:true,message:`${labels[skill]} saved`};
}
