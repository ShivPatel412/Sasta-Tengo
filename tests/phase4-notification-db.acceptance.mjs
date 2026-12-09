import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,transaction} from './lib/db.mjs';
import {deliver,enqueue} from './lib/mail.mjs';
import {queueSystemNotification,defaultPolicy} from './lib/notification-settings.mjs';
const db=database(),base=process.env.APP_ORIGIN;
assert.equal(process.env.DB_NAME,'phase04');
assert.equal(process.env.DB_HOST,'database');
assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');
assert.equal(process.env.PROJECT_AUTOMATION_AUTO_PUBLISH,'0');
assert.equal(base,'http://127.0.0.1:3000');
const env={MAIL_DELIVERY_ENABLED:'1',SMTP_FROM:'Fixture <owner@example.invalid>',LEAD_RECIPIENT:'admin@example.invalid',SMTP_HOST:'smtp.example.invalid',SMTP_PORT:'587',SMTP_USER:'fixture',SMTP_PASSWORD:'synthetic',APP_ORIGIN:base};
const messages=[];
let fail=false;
const createTransport=config=>{
 assert.equal(config.host,'smtp.example.invalid');
 assert.equal(config.requireTLS,true);
 return {sendMail:async m=>{assert.match(m.to,/@example\.invalid$/);messages.push(m);if(fail)throw Error('Synthetic failure');return {accepted:[m.to]};},close(){}};
};
async function call(path,status,data,cookie,origin=base){
 const response=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
 assert.equal(response.status,status,path);return response;
}
const path='/api/admin/notifications';
const rows=async(sql,args=[])=>(await db.execute(sql,args))[0];
try{
 await call(path,401);
 const login=await call('/api/admin/login',200,{email:'owner@example.invalid',password:'Synthetic Phase 4 admin login'});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const history=await call(path,200,undefined,cookie);
 assert.match(history.headers.get('cache-control'),/no-store/);
 assert.equal((await history.json()).delivery_enabled,false);
 const preview=await (await call(path,200,{action:'preview'},cookie)).json();
 assert.equal(preview.sent,false);assert.equal(preview.dry_run,true);
 const policy={...defaultPolicy,contact:{admin:true,client:true}};
 await call(path,403,{action:'preferences',policy},cookie,'https://example.invalid');
 await call(path,200,{action:'preferences',policy},cookie);
 assert.deepEqual((await (await call(path+'?view=preferences',200,undefined,cookie)).json()).policy,policy);
 console.log('PASS authenticated notification history, preferences, CSRF protection and dry-run preview');
 const notice={code:'AUTOMATION_FAILURE',correlation_id:randomUUID()};
 await Promise.all([queueSystemNotification(notice),queueSystemNotification(notice)]);
 const [noticeRow]=await rows('SELECT id FROM next_system_notifications WHERE correlation_id=?',[notice.correlation_id]);
 const outbox=await rows("SELECT id FROM next_mail_outbox WHERE kind='system' AND record_id=?",[noticeRow.id]);
 assert.equal(outbox.length,1);
 const [contact]=await rows('SELECT id FROM contacts LIMIT 1');
 await Promise.all([transaction(c=>enqueue('contact',contact.id,c)),transaction(c=>enqueue('contact',contact.id,c))]);
 assert.equal((await rows("SELECT id FROM next_mail_outbox WHERE kind='contact' AND record_id=?",[contact.id])).length,1);
 console.log('PASS real MySQL concurrent notification deduplication');
 // Existing synthetic contacts, two requests, RSVP and one system notice.
 const before=await rows('SELECT id FROM next_mail_outbox WHERE sent_at IS NULL');
 assert.equal(before.length,5);
 await Promise.all([deliver({env,createTransport}),deliver({env,createTransport})]);
 assert.equal((await rows('SELECT id FROM next_mail_outbox WHERE sent_at IS NULL')).length,0);
 assert.equal(messages.length,8);
 assert.equal(new Set(messages.map(m=>m.messageId)).size,8);
 console.log('PASS concurrent delivery claims and unique synthetic message IDs');
 const failure={code:'RESOURCE_PRESSURE',correlation_id:randomUUID()};
 await queueSystemNotification(failure);
 fail=true;
 assert.equal(await deliver({env,createTransport}),0);
 const [failed]=await rows("SELECT o.id,o.attempts,s.status FROM next_mail_outbox o JOIN next_mail_delivery_state s ON s.outbox_id=o.id WHERE s.status='review_required'");
 assert(failed);assert.equal(Number(failed.attempts),1);
 const count=messages.length;
 await deliver({env,createTransport});assert.equal(messages.length,count);
 await call(path,422,{action:'retry',id:String(failed.id),delivery_reviewed:false},cookie);
 const approval=await (await call(path,200,{action:'retry',id:String(failed.id),delivery_reviewed:true},cookie)).json();
 assert.equal(approval.delay_seconds,60);
 fail=false;
 await deliver({env,createTransport});assert.equal(messages.length,count);
 // Advance only the synthetic row's clock to verify the reviewed retry.
 await db.execute('UPDATE next_mail_outbox SET locked_until=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE id=?',[failed.id]);
 assert.equal(await deliver({env,createTransport}),1);
 const [done]=await rows('SELECT o.attempts,o.sent_at,s.status FROM next_mail_outbox o JOIN next_mail_delivery_state s ON s.outbox_id=o.id WHERE o.id=?',[failed.id]);
 assert.equal(Number(done.attempts),2);assert(done.sent_at);assert.equal(done.status,'sent');
 await call(path,409,{action:'retry',id:String(failed.id),delivery_reviewed:true},cookie);
 console.log('PASS failed delivery hold, reviewed retry delay, recovery and terminal protection');
}finally{await db.end();}
