import test from 'node:test';
import assert from 'node:assert/strict';
import {crmOverview,listLeads} from '../lib/workspace-crm.mjs';
import {contactActivity,saveContactProfile} from '../lib/crm-contacts.mjs';

test('Inbox filters typed sources and inclusive UTC dates using bound parameters',async()=>{
 const calls=[];
 await listLeads(new URL('https://example.invalid/?kind=booking&from=2026-01-01&to=2026-01-09'),async(sql,args)=>{
  calls.push({sql,args});return sql.includes('COUNT(*)')?[{total:0}]:[];
 });
 assert(calls.every(({sql,args})=>sql.includes('is_manual=0')&&sql.includes('created_at<DATE_ADD(?,INTERVAL 1 DAY)')&&args.join(',')==='booking,2026-01-01,2026-01-09'));
 await assert.rejects(listLeads(new URL('https://example.invalid/?from=2026-02-30'),assert.fail),{status:422});
});
test('Overview distinguishes inaccessible sources and true zero',async()=>{
 const result=await crmOverview(async sql=>{
  if(sql.includes('next_lead_conversations'))throw Error('unavailable');
  return sql.includes('upcoming')?[{contacts:0}]:[];
 });
 assert.equal(result.counts.contacts,0);assert.equal(result.followups,null);assert.deepEqual(result.recent,[]);
});
test('Profile edits require validated fields and explicit duplicate confirmation',async()=>{
 const profile={name:'Synthetic',email:'synthetic@example.invalid',phone:'555 010 1234'};
 await assert.rejects(saveContactProfile(null,{...profile,phone:'abc'},assert.fail));
 await assert.rejects(saveContactProfile(null,profile,fn=>fn({execute:async sql=>sql.startsWith('SELECT')?[[{id:1}]]:[{}]})),{status:409});
 const statements=[];
 await saveContactProfile('2',{...profile,confirmDuplicate:true},fn=>fn({execute:async(sql,args)=>{
  statements.push({sql,args});return sql.startsWith('SELECT')?[[{id:2}]]:[{affectedRows:1}];
 }}));
 assert.match(statements.at(-1).sql,/SET name=\?,email=\?,phone=\?/);
 assert(!statements.some(({sql})=>sql.includes('next_mail_outbox')));
});
test('Related lookup scopes candidate matches and never equates numeric IDs across sources',async()=>{
 const calls=[];
 const data=await contactActivity('3',async(sql,args)=>{calls.push(args);return calls.length===1?[{id:'3',is_manual:1,email:'a@example.invalid',phone:null}]:[];});
 assert.equal(data.originalSubmission,false);
 assert.deepEqual(calls[2],['a@example.invalid','','']);
});
