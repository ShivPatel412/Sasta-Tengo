import {statfs} from 'node:fs/promises';
import {freemem,totalmem,cpus} from 'node:os';
import {query} from './db.mjs';
import {dialectSql} from './dialect-sql.mjs';
import {storedSnapshot} from './control-feed.mjs';
import {workflowHealth} from './automation-executions.mjs';
import {telemetrySnapshot,correlationId} from './backend-telemetry.mjs';
let previous={cpu:process.cpuUsage(),time:performance.now()},cpuPercent=null;
export function resourceSnapshot(){
 const now=performance.now(),cpu=process.cpuUsage(),elapsed=now-previous.time;
 if(elapsed>=1000){cpuPercent=((cpu.user-previous.cpu.user)+(cpu.system-previous.cpu.system))/(elapsed*10);previous={cpu,time:now};}
 return {cpu:{process_percent:cpuPercent,reported_logical_cores:cpus().length},
 memory:{process:process.memoryUsage(),reported_os_total:totalmem(),reported_os_free:freemem()},
 scope:'application_container_or_process_not_windows_host'};
}
const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
export function collectorHealth(snapshot,now=Date.now()){
 const time=Date.parse(snapshot?.updated_at),fresh=Number.isFinite(time)&&time<=now+30000&&now-time<120000;
 const n8nTime=Date.parse(snapshot?.source_updated_at?.n8n);
 const n8nFresh=fresh&&Number.isFinite(n8nTime)&&n8nTime<=now+30000&&now-n8nTime<120000;
 const gpu=snapshot?.automations?.gaming_v71?.health;
 return {fresh,updated:fresh?snapshot.updated_at:null,n8n:{status:n8nFresh?'reported_online':'unknown',source:'existing_collector'},
 gpu:{available:fresh&&finite(gpu?.gpu_total_mib)>0?true:null,used_mib:fresh?finite(gpu?.gpu_used_mib):null,total_mib:fresh?finite(gpu?.gpu_total_mib):null}};
}
export async function backendHealth({run=query,readSnapshot=storedSnapshot,space=statfs,env=process.env}={}){
 const checks=await Promise.allSettled([
  run('SELECT 1 AS ready'),readSnapshot(),workflowHealth(run),
  env.MEDIA_STORAGE_ROOT?space(env.MEDIA_STORAGE_ROOT):Promise.reject(Error('Unconfigured storage'))
 ]);
 const database=checks[0].status==='fulfilled';
 const collector=collectorHealth(checks[1].status==='fulfilled'?checks[1].value:null);
 const workflows=checks[2].status==='fulfilled'?checks[2].value:null;
 const disk=checks[3].status==='fulfilled'?checks[3].value:null;
 const storage=disk?{status:'available',free_bytes:Number(disk.bavail)*Number(disk.bsize),total_bytes:Number(disk.blocks)*Number(disk.bsize)}:{status:'unavailable',free_bytes:null,total_bytes:null};
 const telemetry=telemetrySnapshot(),resources=resourceSnapshot(),alerts=[];
 if(!database)alerts.push('DATABASE_UNAVAILABLE');
 if(!disk)alerts.push('STORAGE_UNAVAILABLE');
 if(disk&&storage.free_bytes<1024**3)alerts.push('LOW_DISK_SPACE');
 if(!collector.fresh)alerts.push('COLLECTOR_STALE');
 if(workflows?.some(w=>Number(w.recent_failures)>=5||Number(w.stale_jobs)>0))alerts.push('AUTOMATION_REVIEW_REQUIRED');
 if(telemetry.requests>=20&&telemetry.error_rate>.1)alerts.push('API_ERROR_RATE');
 const status=!database||!disk?'unhealthy':alerts.length?'degraded':'healthy';
 return {status,checked_at:new Date().toISOString(),correlation_id:correlationId(),application:{status:'running'},database:{status:database?'available':'unavailable'},
 storage,resources,collector,telemetry,automations:workflows,alerts};
}
export async function captureHealth(deps={}){
 const health=await backendHealth(deps),run=deps.run||query;
 await run(dialectSql(
  'INSERT INTO next_backend_health_history(correlation_id,status,payload,created_at) VALUES(?,?,?,UTC_TIMESTAMP())',
  'INSERT INTO next_backend_health_history(correlation_id,status,payload,created_at) VALUES($1,$2,$3::jsonb,CURRENT_TIMESTAMP)'
 ),[health.correlation_id,health.status,JSON.stringify(health)]);
 return health;
}
