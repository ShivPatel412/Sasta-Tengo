import {validCount} from './master-kpis.mjs';
import {dialectSql,parseUtcMs} from './dialect-sql.mjs';
import {executionHistory,workflowHealth} from './automation-executions.mjs';
const states=['queued','running','succeeded','failed','uncertain','cancelled'];
const providers=['github','n8n','gaming','job_hunter'];
const safeText=(value,max=255)=>typeof value==='string'?value.slice(0,max):null;
const stamp=value=>{const n=parseUtcMs(value);return Number.isFinite(n)?new Date(n).toISOString():null;};
export function automationSummary(row){
 if(!row)return null;
 const counts=Object.fromEntries(states.map(s=>[s,validCount(row[s])]));
 const total=validCount(row.total);
 if(total===null||Object.values(counts).some(n=>n===null))return null;
 const decided=counts.succeeded+counts.failed;
 return {total,counts,successRate:decided?Math.round(counts.succeeded/decided*1000)/10:null,averageDurationMs:row.average_duration_ms===null?null:validCount(Math.round(Number(row.average_duration_ms))),windowDays:7};
}
export async function masterAutomationOverview(search,run){
 const result={summary:null,history:null,workflows:null,availability:{},checkedAt:new Date().toISOString(),dispatchEnabled:false};
 try{
 const rows=await run(dialectSql(
  "SELECT COUNT(*) total,COALESCE(SUM(status='queued'),0) queued,COALESCE(SUM(status='running'),0) running,COALESCE(SUM(status='succeeded'),0) succeeded,COALESCE(SUM(status='failed'),0) failed,COALESCE(SUM(status='uncertain'),0) uncertain,COALESCE(SUM(status='cancelled'),0) cancelled,AVG(CASE WHEN status IN ('succeeded','failed') THEN duration_ms END) average_duration_ms FROM next_automation_executions WHERE started_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY",
  "SELECT COUNT(*) total,COUNT(*) FILTER (WHERE status='queued') queued,COUNT(*) FILTER (WHERE status='running') running,COUNT(*) FILTER (WHERE status='succeeded') succeeded,COUNT(*) FILTER (WHERE status='failed') failed,COUNT(*) FILTER (WHERE status='uncertain') uncertain,COUNT(*) FILTER (WHERE status='cancelled') cancelled,AVG(CASE WHEN status IN ('succeeded','failed') THEN duration_ms END) average_duration_ms FROM next_automation_executions WHERE started_at>=CURRENT_TIMESTAMP - INTERVAL '7 days'"
 ));
 result.summary=automationSummary(rows[0]);result.availability.summary=result.summary?'available':'unavailable';
 }catch{result.availability.summary='unavailable';}
 try{
 const filters=new URLSearchParams({limit:'10'});
 for(const key of ['status','integration']){const value=search.get(key);if((key==='status'?states:providers).includes(value))filters.set(key,value);}
 const page=Math.min(100000,Math.max(1,Math.floor(Number(search.get('page'))||1)));filters.set('page',String(page));
 const h=await executionHistory(filters,run);
 result.history={total:h.total,page:h.page,limit:h.limit,data:h.data.map(row=>({
 id:String(row.id),workflow:safeText(row.workflow_name),integration:providers.includes(row.integration)?row.integration:'unknown',status:states.includes(row.status)?row.status:'unknown',startedAt:stamp(row.started_at),completedAt:stamp(row.completed_at),durationMs:validCount(row.duration_ms),stale:row.stale===true,retryEligible:row.retry?.eligible===true,errorCode:['TIMEOUT','CONNECTION','CONFIGURATION','UPSTREAM_REJECTED','RATE_LIMIT','CONFLICT','UNKNOWN'].includes(row.error_code)?row.error_code:null
 }))};result.availability.history='available';
 }catch{result.availability.history='unavailable';}
 try{
 const rows=await workflowHealth(run);
 result.workflows=rows.map(row=>({id:safeText(row.workflow_id,128),name:safeText(row.workflow_name),integration:providers.includes(row.integration)?row.integration:'unknown',lastSuccess:stamp(row.last_success),lastFailure:stamp(row.last_failure),recentFailures:validCount(row.recent_failures),staleJobs:validCount(row.stale_jobs)}));
 result.availability.workflows='available';
 }catch{result.availability.workflows='unavailable';}
 return result;
}
