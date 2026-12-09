import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
const context=new AsyncLocalStorage();
const metrics={requests:0,errors:0,total_ms:0,max_ms:0,db_queries:0,db_errors:0,db_total_ms:0};
export function correlationId(){return context.getStore()?.id||randomUUID();}
export function requestContext(work){return context.run({id:randomUUID()},work);}
export function observeRequest(status,ms){
 metrics.requests++;metrics.total_ms+=ms;metrics.max_ms=Math.max(metrics.max_ms,ms);
 if(status>=500)metrics.errors++;
}
export function observeDatabase(ms,failed){metrics.db_queries++;metrics.db_total_ms+=ms;if(failed)metrics.db_errors++;}
export function telemetrySnapshot(){
 return {...metrics,average_ms:metrics.requests?metrics.total_ms/metrics.requests:0,
 error_rate:metrics.requests?metrics.errors/metrics.requests:0,
 db_average_ms:metrics.db_queries?metrics.db_total_ms/metrics.db_queries:0,
 scope:'current_application_process',reset_on_restart:true};
}
export function structuredLog(event,{status,code}={}){
 const known=new Set(['DB_QUEUE_FULL','DB_POOL_UNAVAILABLE','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','ER_ACCESS_DENIED_ERROR','ER_NO_SUCH_TABLE','ER_LOCK_DEADLOCK','ER_LOCK_WAIT_TIMEOUT']);
 console.error(JSON.stringify({time:new Date().toISOString(),level:'error',event,
 correlation_id:correlationId(),status:Number.isInteger(status)?status:503,code:known.has(code)?code:'REQUEST_FAILED'}));
}
