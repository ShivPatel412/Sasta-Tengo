import nodemailer from 'nodemailer';
import {z} from 'zod';
import {query} from './db.mjs';
import {smtpConfiguration,emailTemplate,loadNotificationPolicy} from './notification-settings.mjs';
export async function enqueue(kind,id,connection){
 z.enum(['contact','request','rsvp','system']).parse(kind);
 const claimed=await query('INSERT IGNORE INTO next_mail_dedup(kind,record_id) VALUES (?,?)',[kind,id],connection);
 if(claimed.affectedRows)await query('INSERT INTO next_mail_outbox (kind,record_id,created_at) VALUES (?,?,UTC_TIMESTAMP())',[kind,id],connection);
}
export async function deliver({run=query,env=process.env,createTransport=nodemailer.createTransport}={}){
 if(env.MAIL_DELIVERY_ENABLED!=='1')return 0;
 const config=smtpConfiguration(env),policy=await loadNotificationPolicy(run);
 const transport=createTransport(config.transport);
 let sent=0;
 try{
  const rows=await run(`SELECT * FROM next_mail_outbox WHERE sent_at IS NULL AND attempts<3
 AND (locked_until IS NULL OR locked_until<UTC_TIMESTAMP())
 AND ((attempts=0 AND NOT EXISTS(SELECT 1 FROM next_mail_delivery_state s WHERE s.outbox_id=next_mail_outbox.id))
 OR EXISTS(SELECT 1 FROM next_mail_delivery_state s WHERE s.outbox_id=next_mail_outbox.id AND s.status='retry_approved'))
 ORDER BY id LIMIT 10`);
  for(const job of rows){
   const lock=await run('UPDATE next_mail_outbox SET locked_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE),attempts=attempts+1 WHERE id=? AND attempts=? AND (locked_until IS NULL OR locked_until<UTC_TIMESTAMP()) AND sent_at IS NULL',[job.id,Number(job.attempts||0)]);
   if(!lock.affectedRows)continue;
   await run("INSERT IGNORE INTO next_mail_delivery_state(outbox_id,status,updated_at) VALUES(?,'pending',UTC_TIMESTAMP())",[job.id]);
   const claim=await run("UPDATE next_mail_delivery_state SET status='sending',updated_at=UTC_TIMESTAMP() WHERE outbox_id=? AND status IN ('pending','retry_approved')",[job.id]);
   if(!claim.affectedRows)continue;
   try{
    const table={contact:'contacts',request:'appointments',rsvp:'next_rsvps',system:'next_system_notifications'}[job.kind];
    if(!table)throw Error('Unsupported kind');
    const [record]=await run('SELECT * FROM '+table+' WHERE id=?',[job.record_id]);
    if(!record)throw Error('Record missing');
    const preferences=policy[job.kind],template=emailTemplate(job.kind,record);
    let delivered=0;
    const client=job.kind==='contact'?record.email:job.kind==='request'?record.client_email:null;
    if(preferences.client&&client)z.email().parse(client);
    if(preferences.admin&&!job.admin_sent_at){
     await transport.sendMail({from:config.sender,to:job.kind==='rsvp'?(env.NOTIFICATION_EMAIL?z.email().parse(env.NOTIFICATION_EMAIL):config.recipient):config.recipient,...template,messageId:'<shiv-admin-'+job.id+'@'+config.domain+'>'});
     delivered++;
     await run('UPDATE next_mail_outbox SET admin_sent_at=UTC_TIMESTAMP() WHERE id=?',[job.id]);
    }
    if(preferences.client&&client){await transport.sendMail({from:config.sender,to:client,subject:'Your request has been received',text:'Thank you for getting in touch. Your submission has been received and will be reviewed.',messageId:'<shiv-client-'+job.id+'@'+config.domain+'>'});delivered++;}
    await run('UPDATE next_mail_outbox SET sent_at=UTC_TIMESTAMP(),locked_until=NULL WHERE id=?',[job.id]);
    await run("UPDATE next_mail_delivery_state SET status=?,error_code=NULL,updated_at=UTC_TIMESTAMP() WHERE outbox_id=?",[delivered?'sent':'suppressed',job.id]);
    if(delivered)sent++;
   }catch{
    // A failed SMTP/checkpoint operation may already have delivered. Hold for human review.
    await run("UPDATE next_mail_delivery_state SET status='review_required',error_code='DELIVERY_UNCERTAIN',updated_at=UTC_TIMESTAMP() WHERE outbox_id=?",[job.id]);
    console.error('Mail delivery requires review',{code:'DELIVERY_UNCERTAIN'});
   }
  }
  await run('DELETE FROM next_rate_limits WHERE expires_at<UTC_TIMESTAMP()');
  await run('DELETE FROM next_sessions WHERE expires_at<UTC_TIMESTAMP()');
  return sent;
 }finally{transport.close?.();}
}
