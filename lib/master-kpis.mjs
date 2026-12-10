import {dialectSql} from './dialect-sql.mjs';
const metric=(id,label,value,href,note)=>({id,label,value,href,note,state:value===null?'unavailable':'available'});
export function validCount(value){
 if(value===null||value===undefined||value===''||!['number','string'].includes(typeof value))return null;
 const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
export async function masterKpis(owner,run){
 const read=async(sql,params=[])=>{try{return (await run(sql,params))[0]||{};}catch{return {};}};
 // Sequential bounded aggregate queries avoid unnecessary pool pressure.
 const portfolio=await read('SELECT (SELECT COUNT(*) FROM projects) projects,(SELECT COUNT(*) FROM experience) experience');
 const crm=await read(dialectSql(
  'SELECT (SELECT COUNT(*) FROM contacts WHERE is_manual=0) contacts,(SELECT COUNT(*) FROM appointments) appointments',
  'SELECT (SELECT COUNT(*) FROM contacts WHERE is_manual IS FALSE) contacts,(SELECT COUNT(*) FROM appointments) appointments'
 ));
 const tasks=await read(dialectSql(
  "SELECT COUNT(*) total, COALESCE(SUM(status<>'done'),0) open FROM next_workspace_tasks WHERE owner_id=?",
  "SELECT COUNT(*) total, COUNT(*) FILTER (WHERE status<>'done') open FROM next_workspace_tasks WHERE owner_id=$1"
 ),[owner]);
 const automation=await read(dialectSql(
  "SELECT COUNT(*) total, COALESCE(SUM(status='failed'),0) failed FROM next_automation_executions WHERE started_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY",
  "SELECT COUNT(*) total, COUNT(*) FILTER (WHERE status='failed') failed FROM next_automation_executions WHERE started_at>=CURRENT_TIMESTAMP - INTERVAL '7 days'"
 ));
 const c=validCount(crm.contacts),a=validCount(crm.appointments),open=validCount(tasks.open),failed=validCount(automation.failed);
 return {updatedAt:new Date().toISOString(),metrics:[
  metric('projects','Portfolio projects',validCount(portfolio.projects),'/dashboard/projects','Published portfolio records'),
  metric('experience','Experience records',validCount(portfolio.experience),'/dashboard/experiences','Career history'),
  metric('tasks','Open tasks',open,'/dashboard/tasks','Tasks not marked done'),
  metric('crm','Website inquiries',c===null||a===null?null:c+a,'/dashboard/forms','Contacts and service inquiries'),
  metric('automation','Tracked executions',validCount(automation.total),null,failed===null?'Last 7 days UTC':failed+' failed in last 7 days UTC'),
  {...metric('ideas','Saved ideas',null,null,'Idea Vault not implemented'),state:'planned'}
 ]};
}
export function gamingKpi(data){
 const fresh=data?.production?.fresh===true;
 return metric('gaming','Gaming V7 jobs',fresh&&Array.isArray(data.production.jobs)?data.production.jobs.length:null,'/dashboard/gaming-v7',fresh?'Jobs in current worker snapshot':'Worker snapshot unavailable or stale');
}
