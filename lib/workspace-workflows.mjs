import {beginExecution,recordExecution} from './automation-executions.mjs';
import {z} from 'zod';
import {HttpError,query} from './db.mjs';
import {affectedCount,dialectSql,isPg} from './dialect-sql.mjs';

const configuration=z.array(z.object({id:z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),name:z.string().trim().min(1).max(255),
  url:z.url(),key:z.string().min(32).max(1024).regex(/^[^\x00-\x20\x7f]+$/)}).strict()).max(50);
export const workflowRunSchema=z.object({requestId:z.uuid()}).strict();
export function configuredWorkflows(env=process.env){
  if(!env.WORKSPACE_N8N_WORKFLOWS)return [];
  try{
    const rows=configuration.parse(JSON.parse(env.WORKSPACE_N8N_WORKFLOWS));
    if(new Set(rows.map(row=>row.id)).size!==rows.length)throw new Error();
    for(const row of rows){
      const url=new URL(row.url);
      if(url.protocol!=='https:'||url.hostname!=='n8n.shivpatel.in'||url.port||url.username||url.password||url.search||url.hash||!/^\/webhook\/[a-zA-Z0-9_/-]+$/.test(url.pathname))throw new Error();
    }
    return rows;
  }catch{throw new HttpError(503,'Workflow execution configuration needs attention.');}
}

export function workflowList(snapshot,env=process.env){
  const configured=configuredWorkflows(env),byId=new Map(configured.map(row=>[row.id,row]));
  const rows=(snapshot?.n8n?.workflows||[]).map(row=>({id:String(row.id),name:String(row.name),active:row.active==null?null:Boolean(row.active),agent_count:Number(row.agent_count)||0,updated_at:row.updated_at||null,folder_id:row.folder_id==null?null:String(row.folder_id),runnable:byId.has(String(row.id))}));
  for(const row of configured)if(!snapshot?.n8n?.scope&&!rows.some(item=>item.id===row.id))rows.push({id:row.id,name:row.name,runnable:true});
  return rows;
}

export async function executeWorkflow(owner,id,input,{env=process.env,run=query,send=fetch,begin=beginExecution,record=recordExecution}={}){
  const pg=isPg(env);
  const {requestId}=workflowRunSchema.parse(input);
  const workflow=configuredWorkflows(env).find(row=>row.id===id);
  if(!workflow)throw new HttpError(409,'Connect an authenticated production webhook before running this workflow.');
  // A durable request ID prevents duplicate dispatch after a timeout or a double click.
  const inserted=await run(dialectSql(
    "INSERT IGNORE INTO next_workflow_runs (request_id,owner_id,workflow_id,state,created_at) VALUES (?,?,?,'dispatching',UTC_TIMESTAMP())",
    "INSERT INTO next_workflow_runs (request_id,owner_id,workflow_id,state,created_at) VALUES ($1,$2,$3,'dispatching',CURRENT_TIMESTAMP) ON CONFLICT (request_id) DO NOTHING RETURNING request_id",
    env
  ),[requestId,owner,id]);
  if(!affectedCount(inserted,pg)){
    const [existing]=await run(dialectSql('SELECT workflow_id,state FROM next_workflow_runs WHERE request_id=? AND owner_id=?','SELECT workflow_id,state FROM next_workflow_runs WHERE request_id=$1 AND owner_id=$2',env),[requestId,owner]);
    if(!existing||existing.workflow_id!==id)throw new HttpError(409,'This execution request belongs to another workflow.');
    return {requestId,state:existing.state,duplicate:true};
  }
  let tracked;
  if(env.AUTOMATION_TRACKING_ENABLED==='1'){
    tracked=await begin({workflow_id:id,workflow_name:workflow.name,integration:'n8n',operation:'workflow',idempotency_key:requestId,correlation_id:requestId});
    if(tracked.duplicate){
      await run(dialectSql('UPDATE next_workflow_runs SET state=? WHERE request_id=? AND owner_id=?','UPDATE next_workflow_runs SET state=$1 WHERE request_id=$2 AND owner_id=$3',env),['uncertain',requestId,owner]);
      return {requestId,state:'uncertain',duplicate:true};
    }
    // Establish the running version before handing ownership to the provider.
    await record({id:String(tracked.id),version:Number(tracked.version),status:'running'});
    tracked={...tracked,version:Number(tracked.version)+1};
  }
  let state='uncertain';
  try{
    const response=await send(workflow.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json','X-Workspace-Key':workflow.key,'Idempotency-Key':requestId},
      body:JSON.stringify({requestId,source:'shiv-dashboard',...(tracked?{tracking_id:String(tracked.id),tracking_version:Number(tracked.version),correlation_id:tracked.correlation_id}:{})})});
    // An acknowledgement means accepted, not that the workflow finished successfully.
    state=response.ok?'accepted':[401,403,404,405].includes(response.status)?'rejected':'uncertain';
    await response.body?.cancel();
  }catch{ /* A lost acknowledgement may still mean n8n started the workflow. Never retry automatically. */ }
  await run(dialectSql('UPDATE next_workflow_runs SET state=? WHERE request_id=? AND owner_id=?','UPDATE next_workflow_runs SET state=$1 WHERE request_id=$2 AND owner_id=$3',env),[state,requestId,owner]);
  if(tracked&&state!=='accepted'){
    try{await record({id:String(tracked.id),version:Number(tracked.version),status:state==='rejected'?'failed':'uncertain',error_code:state==='rejected'?'UPSTREAM_REJECTED':'UNKNOWN'});}
    catch(error){if(error.status!==409)throw error; /* Provider already advanced the execution; preserve its state. */}
  }
  return {requestId,state,duplicate:false};
}
