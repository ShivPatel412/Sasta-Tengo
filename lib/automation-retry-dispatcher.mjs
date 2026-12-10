import {query} from './db.mjs';
import {affectedCount,dialectSql,isPg} from './dialect-sql.mjs';
import {recordExecution} from './automation-executions.mjs';
const eligible=new Set(['github:discover','github:inspect','job_hunter:score']);
const handlerKey=row=>[row.integration,row.operation].join(':');
export async function dispatchReviewedRetries({env=process.env,handlers=new Map(),run=query,record=recordExecution,limit=10}={}){
 if(env.AUTOMATION_RETRY_DISPATCH_ENABLED!=='1')return {enabled:false,claimed:0};
 if(env.MIGRATION_READ_ONLY!=='0')return {enabled:false,claimed:0};
 const pg=isPg(env);
 const allowed=Math.max(1,Math.min(10,Math.trunc(Number(limit)||1)));
 const rows=await run(dialectSql(`SELECT id,workflow_id,integration,operation,version,retry_count,max_retries,correlation_id,idempotency_key
 FROM next_automation_executions WHERE status='queued' AND retry_count BETWEEN 1 AND 3
 AND retry_count<=max_retries AND available_at IS NOT NULL AND available_at<=UTC_TIMESTAMP(3)
 AND ((integration='github' AND operation IN ('discover','inspect')) OR (integration='job_hunter' AND operation='score'))
 ORDER BY available_at,id LIMIT ?`,
 `SELECT id,workflow_id,integration,operation,version,retry_count,max_retries,correlation_id,idempotency_key
 FROM next_automation_executions WHERE status='queued' AND retry_count BETWEEN 1 AND 3
 AND retry_count<=max_retries AND available_at IS NOT NULL AND available_at<=CURRENT_TIMESTAMP(3)
 AND ((integration='github' AND operation IN ('discover','inspect')) OR (integration='job_hunter' AND operation='score'))
 ORDER BY available_at,id LIMIT $1`,env),[allowed]);
 let claimed=0,completed=0,held=0,skipped=0;
 for(const row of rows){
  const key=handlerKey(row),handler=handlers.get(row.workflow_id+':'+key);
  if(!eligible.has(key)||typeof handler!=='function'){skipped++;continue;}
  // Atomic compare-and-set, including a fresh circuit check. Never reclaim running jobs.
  const result=await run(dialectSql(`UPDATE next_automation_executions e
 LEFT JOIN (SELECT workflow_id,integration,COUNT(*) failures FROM next_automation_executions
 WHERE status='failed' AND completed_at>DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE)
 GROUP BY workflow_id,integration) f ON f.workflow_id=e.workflow_id AND f.integration=e.integration
 SET e.status='running',e.version=e.version+1,e.heartbeat_at=UTC_TIMESTAMP(3),e.started_at=UTC_TIMESTAMP(3),e.execution_id=NULL,e.duration_ms=NULL
 WHERE e.id=? AND e.version=? AND e.status='queued' AND e.retry_count BETWEEN 1 AND 3
 AND e.retry_count<=e.max_retries AND e.available_at IS NOT NULL AND e.available_at<=UTC_TIMESTAMP(3)
 AND e.integration=? AND e.operation=? AND e.workflow_id=? AND COALESCE(f.failures,0)<5`,
 `UPDATE next_automation_executions e
 SET status='running',version=e.version+1,heartbeat_at=CURRENT_TIMESTAMP(3),started_at=CURRENT_TIMESTAMP(3),execution_id=NULL,duration_ms=NULL
 WHERE e.id=$1 AND e.version=$2 AND e.status='queued' AND e.retry_count BETWEEN 1 AND 3
 AND e.retry_count<=e.max_retries AND e.available_at IS NOT NULL AND e.available_at<=CURRENT_TIMESTAMP(3)
 AND e.integration=$3 AND e.operation=$4 AND e.workflow_id=$5
 AND (SELECT COUNT(*) FROM next_automation_executions f WHERE f.workflow_id=e.workflow_id AND f.integration=e.integration AND f.status='failed' AND f.completed_at>CURRENT_TIMESTAMP(3) - INTERVAL '5 minutes')<5
 RETURNING e.id`,env),
 [row.id,row.version,row.integration,row.operation,row.workflow_id]);
  if(affectedCount(result,pg)!==1){skipped++;continue;}
  claimed++;
  const context=Object.freeze({id:String(row.id),version:Number(row.version)+1,correlation_id:row.correlation_id,idempotency_key:row.idempotency_key,attempt:Number(row.retry_count),signal:AbortSignal.timeout(15000)});
  let outcome;
  try{outcome=await handler(context);}catch{outcome=null;}
  // An ambiguous response is terminal uncertain, not an invitation to replay.
  const status=outcome?.verified===true&&outcome.status==='succeeded'?'succeeded':
   outcome?.verified===true&&outcome.status==='failed'?'failed':'uncertain';
  const code=status==='succeeded'?undefined:status==='failed'&&['TIMEOUT','CONNECTION','RATE_LIMIT'].includes(outcome.error_code)?outcome.error_code:'UNKNOWN';
  try{await record({id:context.id,version:context.version,status,...(code?{error_code:code}:{})},run);if(status==='succeeded')completed++;else held++;}
  catch(error){if(error.status!==409)throw error;held++;}
 }
 return {enabled:true,claimed,completed,held,skipped};
}
