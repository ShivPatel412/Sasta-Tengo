import test from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from '../lib/mail.mjs';
import {defaultPolicy,smtpConfiguration} from '../lib/notification-settings.mjs';
const env={MAIL_DELIVERY_ENABLED:'1',SMTP_FROM:'Fixture <owner@example.invalid>',LEAD_RECIPIENT:'admin@example.invalid',SMTP_HOST:'smtp.example.invalid',SMTP_PORT:'587',SMTP_USER:'fixture',SMTP_PASSWORD:'synthetic',APP_ORIGIN:'https://example.invalid'};
function fixture({policy=defaultPolicy,admin_sent_at=null,attempts=0,claim=true,failSend=false,failCheckpoint=false}={}){
 const messages=[],states=[],queries=[];
 let closed=false,created=0;
 const run=async(sql,args=[])=>{
  queries.push(sql);
  if(sql.startsWith('SELECT policy'))return [{policy}];
  if(sql.startsWith('SELECT * FROM next_mail_outbox'))return [{id:1,kind:'contact',record_id:2,attempts,admin_sent_at}];
  if(sql.startsWith('SELECT * FROM contacts'))return [{id:2,email:'client@example.invalid'}];
  if(sql.includes('SET status=\'sending\''))return {affectedRows:claim?1:0};
  if(sql.includes('SET status=\'review_required\''))states.push('review_required');
  if(sql.includes('SET status=?,error_code'))states.push(args[0]);
  if(failCheckpoint&&sql.includes('SET admin_sent_at='))throw Error('synthetic checkpoint failure');
  return {affectedRows:1};
 };
 const createTransport=cfg=>{
  created++;
  assert.equal(cfg.requireTLS,true);
  assert.equal(cfg.tls.rejectUnauthorized,true);
  return {sendMail:async message=>{messages.push(message);if(failSend)throw Error('synthetic SMTP failure');return {accepted:[message.to]};},close:()=>{closed=true;}};
 };
 return {run,createTransport,messages,states,queries,get closed(){return closed},get created(){return created}};
}
test('SMTP defaults to mandatory STARTTLS and verified certificates',()=>{
 const a=smtpConfiguration(env).transport,b=smtpConfiguration({...env,SMTP_PORT:'465'}).transport;
 assert.equal(a.requireTLS,true);assert.equal(a.secure,false);assert.equal(a.tls.minVersion,'TLSv1.2');
 assert.equal(b.secure,true);assert.equal(b.requireTLS,false);
});
test('disabled mail never constructs transport',async()=>{
 const f=fixture();assert.equal(await deliver({...f,env:{...env,MAIL_DELIVERY_ENABLED:'0'}}),0);assert.equal(f.created,0);
});
test('confirmed synthetic delivery sends admin and client exactly once per claim',async()=>{
 const f=fixture();assert.equal(await deliver({...f,env}),1);
 assert.deepEqual(f.messages.map(x=>x.to),['admin@example.invalid','client@example.invalid']);
 assert.equal(new Set(f.messages.map(x=>x.messageId)).size,2);assert.deepEqual(f.states,['sent']);assert.equal(f.closed,true);
});
test('lost claim cannot deliver',async()=>{
 const f=fixture({claim:false});assert.equal(await deliver({...f,env}),0);assert.equal(f.messages.length,0);
});
test('suppression respects both recipient preferences',async()=>{
 const f=fixture({policy:{...defaultPolicy,contact:{admin:false,client:false}}});
 assert.equal(await deliver({...f,env}),0);assert.equal(f.messages.length,0);assert.deepEqual(f.states,['suppressed']);
});
test('reviewed retry preserves prior admin delivery checkpoint',async()=>{
 const f=fixture({admin_sent_at:'synthetic',attempts:1});
 assert.equal(await deliver({...f,env}),1);assert.deepEqual(f.messages.map(x=>x.to),['client@example.invalid']);
});
test('SMTP failure and lost checkpoint hold delivery for review',async()=>{
 for(const config of [{failSend:true},{failCheckpoint:true}]){
  const f=fixture(config);assert.equal(await deliver({...f,env}),0);
  assert.equal(f.messages.length,1);assert.deepEqual(f.states,['review_required']);assert.equal(f.closed,true);
  assert.equal(f.queries.some(q=>q.includes('SET sent_at=')),false);
 }
});
