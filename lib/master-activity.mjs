import {dialectSql,parseUtcMs} from './dialect-sql.mjs';
const getSources=()=>[
 {key:'projects',sql:'SELECT id,title,updated_at AS at FROM projects ORDER BY updated_at DESC,id DESC LIMIT 12',label:r=>'Portfolio record updated',detail:r=>r.title,route:'/dashboard/projects/'},
 {key:'crm',sql:dialectSql('SELECT id,created_at AS at FROM contacts WHERE is_manual=0 ORDER BY created_at DESC,id DESC LIMIT 12','SELECT id,created_at AS at FROM contacts WHERE is_manual IS FALSE ORDER BY created_at DESC,id DESC LIMIT 12'),label:()=> 'Contact inquiry received',route:'/dashboard/contacts/'},
 {key:'appointments',sql:'SELECT id,created_at AS at FROM appointments ORDER BY created_at DESC,id DESC LIMIT 12',label:()=> 'Service inquiry received',route:'/dashboard/appointments/'},
 {key:'tasks',sql:dialectSql('SELECT id,title,updated_at AS at,status FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC,id DESC LIMIT 12','SELECT id,title,updated_at AS at,status FROM next_workspace_tasks WHERE owner_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 12'),owner:true,label:()=> 'Task record updated',detail:r=>r.title,href:'/dashboard/tasks'},
 {key:'automation',sql:'SELECT id,workflow_name,status,COALESCE(completed_at,started_at) AS at FROM next_automation_executions ORDER BY COALESCE(completed_at,started_at) DESC,id DESC LIMIT 12',label:()=> 'Tracked automation execution',detail:r=>r.workflow_name},
 {key:'gaming',sql:dialectSql('SELECT request_id AS id,state AS status,created_at AS at FROM next_v7_source_requests WHERE owner_id=? ORDER BY created_at DESC,request_id DESC LIMIT 12','SELECT request_id AS id,state AS status,created_at AS at FROM next_v7_source_requests WHERE owner_id=$1 ORDER BY created_at DESC,request_id DESC LIMIT 12'),owner:true,label:()=> 'Gaming source request recorded',href:'/dashboard/gaming-v7'},
 {key:'notifications',sql:'SELECT id,kind,created_at AS at FROM next_mail_outbox ORDER BY created_at DESC,id DESC LIMIT 12',label:()=> 'Notification queued',detail:r=>r.kind,href:'/dashboard/settings'}
];
const safeText=v=>typeof v==='string'?v.slice(0,200):null;
const statuses=new Set(['queued','running','succeeded','failed','cancelled','uncertain','todo','in_progress','review','done','V71_PENDING','V71_ACCEPTED']);
function timestamp(value){
 const n=parseUtcMs(value);
 return Number.isFinite(n)?new Date(n).toISOString():null;
}
export async function masterActivity(owner,run){
 const events=[],availability={};
 for(const source of getSources()){
  try{
   const rows=await run(source.sql,source.owner?[owner]:[]);
   availability[source.key]='available';
   for(const row of rows.slice(0,12)){
    const at=timestamp(row.at),id=String(row.id??'');
    if(!at||!/^[A-Za-z0-9_-]{1,64}$/.test(id))continue;
    events.push({id:source.key+':'+id,source:source.key,label:source.label(row),detail:safeText(source.detail?.(row)),at,status:statuses.has(row.status)?row.status:null,href:source.href||(source.route&&/^[1-9][0-9]{0,19}$/.test(id)?source.route+id:null)});
   }
  }catch{availability[source.key]='unavailable';}
 }
 availability.ideas='planned';
 return {events:events.sort((a,b)=>b.at.localeCompare(a.at)||a.id.localeCompare(b.id)).slice(0,40),availability,checkedAt:new Date().toISOString()};
}
