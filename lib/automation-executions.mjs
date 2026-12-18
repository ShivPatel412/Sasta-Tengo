import {correlationId} from './backend-telemetry.mjs';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {query,HttpError,transaction} from './db.mjs';
import {affectedCount,dialectSql,isPg,parseUtcMs,whereBuilder} from './dialect-sql.mjs';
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
 const pg=isPg();
 const data=executionInput.parse(input),correlation=data.correlation_id||correlationId();
 const digest=createHash('sha256').update(data.workflow_id+':'+data.operation+':'+data.idempotency_key).digest('hex');
 const result=await run(dialectSql(
  "INSERT IGNORE INTO next_automation_executions (workflow_id,workflow_name,integration,operation,idempotency_key,correlation_id,started_at,heartbeat_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
  "INSERT INTO next_automation_executions (workflow_id,workflow_name,integration,operation,idempotency_key,correlation_id,started_at,heartbeat_at) VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3)) ON CONFLICT (integration, idempotency_key) DO NOTHING RETURNING id"
 ),[data.workflow_id,data.workflow_name,data.integration,data.operation,digest,correlation]);
 const [row]=await run(dialectSql(
  'SELECT * FROM next_automation_executions WHERE integration=? AND idempotency_key=?',
  'SELECT * FROM next_automation_executions WHERE integration=$1 AND idempotency_key=$2'
 ),[data.integration,digest]);
 if(!row)throw new HttpError(503,'Execution tracking is unavailable.');
 return {...row,duplicate:affectedCount(result,pg)===0};
}
export async function recordExecution(input,run=query){
 const pg=isPg();
 const event=executionEvent.parse(input),terminal=event.status!=='running';
 const result=await run(dialectSql(
  `UPDATE next_automation_executions SET status=?,execution_id=COALESCE(?,execution_id),error_code=?,
 heartbeat_at=UTC_TIMESTAMP(3),completed_at=IF(?,UTC_TIMESTAMP(3),NULL),
 duration_ms=IF(?,TIMESTAMPDIFF(MICROSECOND,started_at,UTC_TIMESTAMP(3)) DIV 1000,NULL),version=version+1
 WHERE id=? AND version=? AND status IN ('queued','running') AND (available_at IS NULL OR available_at<=UTC_TIMESTAMP(3))`,
  `UPDATE next_automation_executions SET status=$1,execution_id=COALESCE($2,execution_id),error_code=$3,
 heartbeat_at=CURRENT_TIMESTAMP(3),completed_at=CASE WHEN $4::boolean THEN CURRENT_TIMESTAMP(3) ELSE NULL END,
 duration_ms=CASE WHEN $5::boolean THEN GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP(3) - started_at)) * 1000))::bigint ELSE NULL END,version=version+1
 WHERE id=$6 AND version=$7 AND status IN ('queued','running') AND (available_at IS NULL OR available_at<=CURRENT_TIMESTAMP(3))
 RETURNING id`
 ),[event.status,event.execution_id??null,event.error_code??null,terminal,terminal,event.id,event.version]);
 if(!affectedCount(result,pg))throw new HttpError(409,'Execution changed or already completed.');
 return {ok:true,version:event.version+1};
}
export function historyFilters(search){
 const pg=isPg();
 const page=Math.max(1,Math.min(100000,Number(search.get('page'))||1))|0;
 const limit=Math.max(1,Math.min(100,Number(search.get('limit'))||25))|0;
 const wb=whereBuilder(pg);
 for(const field of ['workflow_id','integration','status']){
  const value=search.get(field);
  if(value){if(!/^[A-Za-z0-9_.:-]{1,128}$/.test(value))throw new HttpError(422,'Invalid history filter.');wb.add(`${field}=?`,p=>`${field}=${p}`,value);}
 }
 const where=wb.where();
 return {page,limit,where:where?' '+where:'',values:wb.values};
}
export async function executionHistory(search,run=query){
 const pg=isPg();
 const {page,limit,where,values}=historyFilters(search);
 const [counts]=await run('SELECT COUNT(*) total FROM next_automation_executions'+where,values);
 const rows=await run(
  pg
   ? `SELECT * FROM next_automation_executions${where} ORDER BY started_at DESC,id DESC LIMIT $${values.length+1} OFFSET $${values.length+2}`
   : `SELECT * FROM next_automation_executions${where} ORDER BY started_at DESC,id DESC LIMIT ? OFFSET ?`,
  [...values,limit,(page-1)*limit]
 );
 return {data:rows.map(row=>({...row,stale:['running','queued'].includes(row.status)&&Date.now()-parseUtcMs(row.heartbeat_at)>300000,retry:retryDecision(row)})),total:Number(counts.total),page,limit};
}
export async function workflowHealth(run=query){
 return run(dialectSql(`SELECT workflow_id,MAX(workflow_name) workflow_name,MAX(integration) integration,
 MAX(CASE WHEN status='succeeded' THEN completed_at END) last_success,
 MAX(CASE WHEN status='failed' THEN completed_at END) last_failure,
 SUM(status='failed' AND started_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)) recent_failures,
 SUM(status IN ('queued','running') AND heartbeat_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)) stale_jobs
 FROM next_automation_executions GROUP BY workflow_id,integration LIMIT 100`,
 `SELECT workflow_id,MAX(workflow_name) workflow_name,MAX(integration) integration,
 MAX(CASE WHEN status='succeeded' THEN completed_at END) last_success,
 MAX(CASE WHEN status='failed' THEN completed_at END) last_failure,
 COUNT(*) FILTER (WHERE status='failed' AND started_at>CURRENT_TIMESTAMP - INTERVAL '5 minutes') recent_failures,
 COUNT(*) FILTER (WHERE status IN ('queued','running') AND heartbeat_at<CURRENT_TIMESTAMP - INTERVAL '5 minutes') stale_jobs
 FROM next_automation_executions GROUP BY workflow_id,integration LIMIT 100`));
}
export async function retryExecution(id,run=transaction){
 if(!/^[1-9][0-9]{0,19}$/.test(String(id)))throw new HttpError(422,'Invalid execution ID.');
 return run(async connection=>{
  const [row]=await query(dialectSql('SELECT * FROM next_automation_executions WHERE id=? FOR UPDATE','SELECT * FROM next_automation_executions WHERE id=$1 FOR UPDATE'),[id],connection);
  if(!row)throw new HttpError(404,'Execution not found.');
  if(!retryDecision(row).eligible)throw new HttpError(409,'Manual investigation is required; retry is not safe.');
  const [breaker]=await query(dialectSql(
   "SELECT COUNT(*) failures FROM next_automation_executions WHERE workflow_id=? AND status='failed' AND completed_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)",
   "SELECT COUNT(*) failures FROM next_automation_executions WHERE workflow_id=$1 AND status='failed' AND completed_at>CURRENT_TIMESTAMP - INTERVAL '5 minutes'"
  ),[row.workflow_id],connection);
  if(Number(breaker.failures)>=5)throw new HttpError(409,'Workflow circuit is open; review recent failures.');
  const delay=Math.ceil(retryDecision(row).delay_ms/1000);
  await query(dialectSql(
   "UPDATE next_automation_executions SET status='queued',retry_count=retry_count+1,version=version+1,available_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL ? SECOND),completed_at=NULL,error_code=NULL,heartbeat_at=UTC_TIMESTAMP(3) WHERE id=?",
   "UPDATE next_automation_executions SET status='queued',retry_count=retry_count+1,version=version+1,available_at=CURRENT_TIMESTAMP(3) + ($1 * INTERVAL '1 second'),completed_at=NULL,error_code=NULL,heartbeat_at=CURRENT_TIMESTAMP(3) WHERE id=$2"
  ),[delay,id],connection);
  // A retry request does not dispatch a workflow or perform an external action.
  return {id:String(id),status:'queued',execution_started:false,delay_seconds:delay};
 });
}
