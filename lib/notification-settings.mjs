import {queueStatement} from './queue-sql.mjs';
import {z} from 'zod';
import {query,HttpError,transaction} from './db.mjs';
const choices=z.object({admin:z.boolean(),client:z.boolean()}).strict();
export const notificationPolicy=z.object({contact:choices,request:choices,rsvp:choices,system:choices}).strict();
export const defaultPolicy={contact:{admin:true,client:true},request:{admin:true,client:true},rsvp:{admin:true,client:false},system:{admin:true,client:false}};
export function smtpConfiguration(env=process.env){
 try{
  const sender=z.string().min(1).max(320).refine(s=>!/[\r\n]/.test(s)).parse(env.SMTP_FROM);
  z.email().parse(sender.match(/^[^<>]+<([^<>]+)>$/)?.[1]?.trim()||sender);
  const recipient=z.email().parse(env.LEAD_RECIPIENT);
  const host=z.string().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/).parse(env.SMTP_HOST);
  const port=z.coerce.number().int().min(1).max(65535).parse(env.SMTP_PORT||587);
  const user=z.string().min(1).parse(env.SMTP_USER),pass=z.string().min(1).parse(env.SMTP_PASSWORD);
  const origin=new URL(env.APP_ORIGIN);if(!['https:','http:'].includes(origin.protocol)||origin.username||origin.password)throw Error();
  return {sender,recipient,domain:origin.hostname,transport:{host,port,secure:env.SMTP_SECURE==='true'||port===465,auth:{user,pass},requireTLS:!(env.SMTP_SECURE==='true'||port===465),tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},connectionTimeout:10000,socketTimeout:15000}};
 }catch{throw new HttpError(503,'SMTP not configured.');}
}
export function emailTemplate(kind,record){
 if(kind==='rsvp')return {subject:'Birthday RSVP received',text:'Birthday RSVP\n\n'+JSON.stringify(typeof record.payload==='string'?JSON.parse(record.payload):record.payload,null,2)};
 if(kind==='system')return {subject:'Dashboard system notification',text:'A system event ('+String(record.code).replace(/[^A-Z_]/g,'').slice(0,40)+') requires review in Settings.'};
 return {subject:kind==='contact'?'New website contact':record.request_data?'New project request':'New appointment',
  text:'A new submission (#'+record.id+') is available in your dashboard.'};
}
export async function loadNotificationPolicy(run=query){
 const rows=await run('SELECT policy FROM next_notification_preferences WHERE id=1');
 const value=Array.isArray(rows)?rows[0]?.policy:null;
 return value?notificationPolicy.parse(typeof value==='string'?JSON.parse(value):value):defaultPolicy;
}
export async function saveNotificationPolicy(input,run=query){
 const policy=notificationPolicy.parse(input);
 await run(queueStatement("INSERT INTO next_notification_preferences(id,policy,updated_at) VALUES(1,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE policy=VALUES(policy),updated_at=VALUES(updated_at)","INSERT INTO next_notification_preferences(id,policy,updated_at) VALUES(1,$1::jsonb,CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET policy=EXCLUDED.policy,updated_at=EXCLUDED.updated_at"),[JSON.stringify(policy)]);
 return policy;
}
export async function notificationHistory(search,run=query){
 const page=Math.max(1,Math.min(100000,Number(search.get('page'))||1))|0;
 const rows=await run(queueStatement("SELECT o.id,o.kind,o.record_id,o.attempts,o.created_at,o.admin_sent_at,o.sent_at,\n COALESCE(s.status,IF(o.sent_at IS NOT NULL,'sent',IF(o.attempts>0,'review_required','pending'))) status,s.error_code\n FROM next_mail_outbox o LEFT JOIN next_mail_delivery_state s ON s.outbox_id=o.id\n ORDER BY o.id DESC LIMIT 25 OFFSET ?","SELECT o.id,o.kind,o.record_id,o.attempts,o.created_at,o.admin_sent_at,o.sent_at,\n COALESCE(s.status,CASE WHEN o.sent_at IS NOT NULL THEN 'sent' WHEN o.attempts>0 THEN 'review_required' ELSE 'pending' END) status,s.error_code\n FROM next_mail_outbox o LEFT JOIN next_mail_delivery_state s ON s.outbox_id=o.id\n ORDER BY o.id DESC LIMIT 25 OFFSET $1"),[(page-1)*25]);
 return {data:rows,page,limit:25,delivery_enabled:process.env.MAIL_DELIVERY_ENABLED==='1'};
}
export async function approveNotificationRetry(input,run=transaction){
 const {id}=z.object({id:z.string().regex(/^[1-9][0-9]{0,19}$/),delivery_reviewed:z.literal(true)}).strict().parse(input);
 return run(async connection=>{
  const [row]=await query(queueStatement("SELECT attempts,sent_at FROM next_mail_outbox WHERE id=? FOR UPDATE","SELECT attempts,sent_at FROM next_mail_outbox WHERE id=$1 FOR UPDATE"),[id],connection);
  if(!row)throw new HttpError(404,'Notification not found.');
  if(row.sent_at||row.attempts>=3)throw new HttpError(409,'Notification is complete or retry limit reached.');
  const [state]=await query(queueStatement("SELECT status FROM next_mail_delivery_state WHERE outbox_id=? FOR UPDATE","SELECT status FROM next_mail_delivery_state WHERE outbox_id=$1 FOR UPDATE"),[id],connection);
  if(state?.status==='sending')throw new HttpError(409,'Delivery may still be in progress. Review the provider receipt first.');
  await query(queueStatement("INSERT INTO next_mail_delivery_state(outbox_id,status,updated_at) VALUES(?,'retry_approved',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE status='retry_approved',error_code=NULL,updated_at=UTC_TIMESTAMP()","INSERT INTO next_mail_delivery_state(outbox_id,status,updated_at) VALUES($1,'retry_approved',CURRENT_TIMESTAMP) ON CONFLICT (outbox_id) DO UPDATE SET status='retry_approved',error_code=NULL,updated_at=CURRENT_TIMESTAMP"),[id],connection);
  await query(queueStatement("UPDATE next_mail_outbox SET locked_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND) WHERE id=?","UPDATE next_mail_outbox SET locked_until=CURRENT_TIMESTAMP+INTERVAL '60 seconds' WHERE id=$1"),[id],connection);
  return {id,status:'retry_approved',sent:false,delay_seconds:60};
 });
}
export async function queueSystemNotification(input,run=transaction){
 const {code,correlation_id}=z.object({code:z.enum(['DATABASE_UNAVAILABLE','STORAGE_UNAVAILABLE','AUTOMATION_FAILURE','RESOURCE_PRESSURE']),correlation_id:z.uuid()}).strict().parse(input);
 return run(async connection=>{
  await query(queueStatement("INSERT IGNORE INTO next_system_notifications(code,correlation_id,created_at,updated_at) VALUES(?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())","INSERT INTO next_system_notifications(code,correlation_id,created_at,updated_at) VALUES($1,$2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT (code,correlation_id) DO NOTHING"),[code,correlation_id],connection);
  const [row]=await query(queueStatement("SELECT id FROM next_system_notifications WHERE code=? AND correlation_id=?","SELECT id FROM next_system_notifications WHERE code=$1 AND correlation_id=$2"),[code,correlation_id],connection);
  const {enqueue}=await import('./mail.mjs');await enqueue('system',row.id,connection);return {queued:true};
 });
}
