import {z} from 'zod';
import {query} from './db.mjs';
import {dialectSql,isPg,parseUtcMs} from './dialect-sql.mjs';
const getDefinitions=()=>[
 ['crm',dialectSql("SELECT id,created_at at,'Contact received' label,'info' severity FROM contacts WHERE is_manual=0 ORDER BY id DESC LIMIT 20","SELECT id,created_at at,'Contact received' label,'info' severity FROM contacts WHERE is_manual IS FALSE ORDER BY id DESC LIMIT 20"),'/dashboard/forms'],
 ['appointments',"SELECT id,created_at at,'Service inquiry received' label,'info' severity FROM appointments ORDER BY id DESC LIMIT 20",'/dashboard/forms'],
 ['approvals',"SELECT id,updated_at at,revision,'GitHub approval pending' label,'warning' severity FROM project_automation_drafts WHERE status='pending' ORDER BY updated_at DESC,id DESC LIMIT 20",'/dashboard/projects/github'],
 ['automation',"SELECT id,completed_at at,version,'Tracked automation failed' label,'danger' severity FROM next_automation_executions WHERE status='failed' ORDER BY completed_at DESC,id DESC LIMIT 20",'/dashboard'],
 ['gaming',dialectSql("SELECT request_id id,created_at at,state,'Gaming source intake recorded' label,'info' severity FROM next_v7_source_requests WHERE owner_id=? ORDER BY created_at DESC,request_id LIMIT 20","SELECT request_id id,created_at at,state,'Gaming source intake recorded' label,'info' severity FROM next_v7_source_requests WHERE owner_id=$1 ORDER BY created_at DESC,request_id LIMIT 20"),'/dashboard/gaming-v7'],
 ['system',"SELECT id,created_at at,code,'System alert requires review' label,'warning' severity FROM next_system_notifications ORDER BY id DESC LIMIT 20",'/dashboard/settings'],
 ['delivery',dialectSql("SELECT o.id,o.created_at at,COALESCE(s.status,IF(o.sent_at IS NOT NULL,'sent','queued')) state,'Email queue record' label,'info' severity FROM next_mail_outbox o LEFT JOIN next_mail_delivery_state s ON s.outbox_id=o.id ORDER BY o.id DESC LIMIT 20","SELECT o.id,o.created_at at,COALESCE(s.status,CASE WHEN o.sent_at IS NOT NULL THEN 'sent' ELSE 'queued' END) state,'Email queue record' label,'info' severity FROM next_mail_outbox o LEFT JOIN next_mail_delivery_state s ON s.outbox_id=o.id ORDER BY o.id DESC LIMIT 20"),'/dashboard/settings'],
 ['health',"SELECT id,created_at at,status,'Recorded server health alert' label,'warning' severity FROM next_backend_health_history WHERE status IN ('degraded','unhealthy') ORDER BY id DESC LIMIT 20",'/dashboard/settings']
];
export const readInput=z.object({keys:z.array(z.string().max(160).regex(/^[a-z]+:[A-Za-z0-9_-]{1,64}(?::[A-Za-z0-9_-]{1,64})?$/)).min(1).max(50)}).strict();
export async function masterNotifications(owner,run=query){
 const pg=isPg();
 const events=[],availability={};
 for(const [category,sql,href] of getDefinitions()){
  try{
   const rows=await run(sql,category==='gaming'?[owner]:[]);availability[category]='available';
   for(const row of rows){
    const id=String(row.id),version=category==='approvals'?String(row.revision).slice(0,16):row.version??row.state??row.status??'';
    if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||version&&!/^[A-Za-z0-9_-]{1,64}$/.test(String(version)))continue;
    const at=parseUtcMs(row.at);
    if(!Number.isFinite(at))continue;
    events.push({key:category+':'+id+(version?':'+version:''),category,label:row.label,severity:row.severity,at:new Date(at).toISOString(),href,
     detail:category==='delivery'?'Email state: '+row.state+' (not an in-app delivery receipt)':category==='gaming'?'Recorded intake: '+row.state:category==='health'?'Recorded snapshot, not live connectivity':null});
   }
  }catch{availability[category]='unavailable';}
 }
 const data=events.sort((a,b)=>b.at.localeCompare(a.at)||a.key.localeCompare(b.key)).slice(0,50);
 let readStateAvailable=true,seen=new Set();
 try{
  const readSql=pg
   ? ('SELECT event_key FROM next_master_notification_reads WHERE owner_id=$1'+(data.length?' AND event_key IN ('+data.map((_,idx)=>'$'+(idx+2)).join(',')+')':' AND FALSE'))
   : ('SELECT event_key FROM next_master_notification_reads WHERE owner_id=?'+(data.length?' AND event_key IN ('+data.map(()=>'?').join(',')+')':' AND 1=0'));
  seen=new Set((await run(readSql,[owner,...data.map(e=>e.key)])).map(r=>r.event_key));
 }catch{readStateAvailable=false;}
 return {data:data.map(e=>({...e,read:readStateAvailable?seen.has(e.key):null})),availability,readStateAvailable,
 unread:readStateAvailable?data.filter(e=>!seen.has(e.key)).length:null,scope:'Latest 50 available records',ideas:'planned'};
}
export async function markNotificationsRead(owner,input,run=query){
 const {keys}=readInput.parse(input);
 for(const key of new Set(keys))await run(dialectSql(
  'INSERT IGNORE INTO next_master_notification_reads(owner_id,event_key,read_at) VALUES(?,?,UTC_TIMESTAMP())',
  'INSERT INTO next_master_notification_reads(owner_id,event_key,read_at) VALUES($1,$2,CURRENT_TIMESTAMP) ON CONFLICT (owner_id, event_key) DO NOTHING'
 ),[owner,key]);
 return {ok:true};
}
