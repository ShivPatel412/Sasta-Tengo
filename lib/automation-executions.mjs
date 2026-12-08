import {correlationId} from './backend-telemetry.mjs';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {query,HttpError,transaction} from './db.mjs';
const id=z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
export const executionInput=z.object({
 workflow_id:id,workflow_name:z.string().trim().min(1).max(255),
 integration:z.enum(['github','n8n','gaming','job_hunter']),
 operation:z.enum(['discover','inspect','prepare','score','render','publish','email','submit','workflow']),
 idempotency_key:z.string().min(1).max(512),correlation_id:z.uuid().optional()
}).strict();
export const executionEvent=z.object({
 id:z.string().regex(/^[1-9][0-9]{0,19}$/),version:z.number().int().positive(),
 status:z.enum(['running','succeeded','failed','uncertain','cancelled']),
 execution_id:id.optional(),
 error_code:z.enum(['TIMEOUT','CONNECTION','CONFIGURATION','UPSTREAM_REJECTED','RATE_LIMIT','CONFLICT','UNKNOWN']).optional()
}).strict();
const failureCodes=new Set(['TIMEOUT','CONNECTION','RATE_LIMIT']);
const retryableOperations=new Set(['discover','inspect','score']);
export function retryDecision(row,now=Date.now()){
 const count=Number(row.retry_count||0),max=Math.min(3,Number(row.max_retries??3));
 const terminal=row.status==='failed',known=failureCodes.has(row.error_code);
 const eligible=terminal&&known&&retryableOperations.has(row.operation)&&count<max;
 const delay_ms=Math.min(300000,1000*2**Math.min(count,8));
 return {eligible,automatic:false,manual_review_required:true,delay_ms,
  next_retry_at:eligible?new Date(now+delay_ms).toISOString():null,
  reason:eligible?'REVIEW_REQUIRED':row.status==='uncertain'?'OUTCOME_UNKNOWN':'NOT_RETRYABLE'};
}
export async function beginExecution(input,run=query){
 const data=executionInput.parse(input),correlation=data.correlation_id||correlationId();
 const digest=createHash('sha256').update(data.workflow_id+':'+data.operation+':'+data.idempotency_key).digest('hex');
 const result=await run("INSERT IGNORE INTO next_automation_executions (workflow_id,workflow_name,integration,operation,idempotency_key,correlation_id,started_at,heartbeat_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
 [data.workflow_id,data.workflow_name,data.integration,data.operation,digest,correlation]);
 const [row]=await run('SELECT * FROM next_automation_executions WHERE integration=? AND idempotency_key=?',[data.integration,digest]);
 if(!row)throw new HttpError(503,'Execution tracking is unavailable.');
 return {...row,duplicate:!result.affectedRows};
}
export async function recordExecution(input,run=query){
 const event=executionEvent.parse(input),terminal=event.status!=='running';
 const result=await run(`UPDATE next_automation_executions SET status=?,execution_id=COALESCE(?,execution_id),error_code=?,
 heartbeat_at=UTC_TIMESTAMP(3),completed_at=IF(?,UTC_TIMESTAMP(3),NULL),
 duration_ms=IF(?,TIMESTAMPDIFF(MICROSECOND,started_at,UTC_TIMESTAMP(3)) DIV 1000,NULL),version=version+1
 WHERE id=? AND version=? AND status IN ('queued','running') AND (available_at IS NULL OR available_at<=UTC_TIMESTAMP(3))`,
 [event.status,event.execution_id??null,event.error_code??null,terminal,terminal,event.id,event.version]);
 if(!result.affectedRows)throw new HttpError(409,'Execution changed or already completed.');
 return {ok:true,version:event.version+1};
}
export function historyFilters(search){
 const page=Math.max(1,Math.min(100000,Number(search.get('page'))||1))|0;
 const limit=Math.max(1,Math.min(100,Number(search.get('limit'))||25))|0;
 const clauses=[],values=[];
 for(const field of ['workflow_id','integration','status']){
  const value=search.get(field);
  if(value){if(!/^[A-Za-z0-9_.:-]{1,128}$/.test(value))throw new HttpError(422,'Invalid history filter.');clauses.push(field+'=?');values.push(value);}
 }
 return {page,limit,where:clauses.length?' WHERE '+clauses.join(' AND '):'',values};
}
export async function executionHistory(search,run=query){
 const {page,limit,where,values}=historyFilters(search);
 const [[counts],rows]=await Promise.all([run('SELECT COUNT(*) total FROM next_automation_executions'+where,values),
 run('SELECT * FROM next_automation_executions'+where+' ORDER BY started_at DESC,id DESC LIMIT ? OFFSET ?',[...values,limit,(page-1)*limit])]);
 return {data:rows.map(row=>({...row,stale:['running','queued'].includes(row.status)&&Date.now()-Date.parse(String(row.heartbeat_at).replace(' ','T')+'Z')>300000,retry:retryDecision(row)})),total:Number(counts.total),page,limit};
}
export async function workflowHealth(run=query){
 return run(`SELECT workflow_id,MAX(workflow_name) workflow_name,MAX(integration) integration,
 MAX(CASE WHEN status='succeeded' THEN completed_at END) last_success,
 MAX(CASE WHEN status='failed' THEN completed_at END) last_failure,
 SUM(status='failed' AND started_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)) recent_failures,
 SUM(status IN ('queued','running') AND heartbeat_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)) stale_jobs
 FROM next_automation_executions GROUP BY workflow_id,integration LIMIT 100`);
}
export async function retryExecution(id,run=transaction){
 if(!/^[1-9][0-9]{0,19}$/.test(String(id)))throw new HttpError(422,'Invalid execution ID.');
 return run(async connection=>{
  const [row]=await query('SELECT * FROM next_automation_executions WHERE id=? FOR UPDATE',[id],connection);
  if(!row)throw new HttpError(404,'Execution not found.');
  if(!retryDecision(row).eligible)throw new HttpError(409,'Manual investigation is required; retry is not safe.');
  const [breaker]=await query("SELECT COUNT(*) failures FROM next_automation_executions WHERE workflow_id=? AND status='failed' AND completed_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)",[row.workflow_id],connection);
  if(Number(breaker.failures)>=5)throw new HttpError(409,'Workflow circuit is open; review recent failures.');
  const delay=Math.ceil(retryDecision(row).delay_ms/1000);
  await query("UPDATE next_automation_executions SET status='queued',retry_count=retry_count+1,version=version+1,available_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL ? SECOND),completed_at=NULL,error_code=NULL,heartbeat_at=UTC_TIMESTAMP(3) WHERE id=?",[delay,id],connection);
  // A retry request does not dispatch a workflow or perform an external action.
  return {id:String(id),status:'queued',execution_started:false,delay_seconds:delay};
 });
}
