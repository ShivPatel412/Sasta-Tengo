import test from 'node:test';import assert from 'node:assert/strict';
import {masterNotifications,markNotificationsRead,readInput} from '../lib/master-notifications.mjs';
test('notification read persistence is owner scoped, bounded and parameterized',async()=>{
 const calls=[];await markNotificationsRead(7,{keys:['crm:1','crm:1']},async(s,v)=>{calls.push([s,v]);});
 assert.equal(calls.length,1);assert.deepEqual(calls[0][1],[7,'crm:1']);
 assert.equal(readInput.safeParse({keys:['<script>']}).success,false);
 assert.equal(readInput.safeParse({keys:['a'.repeat(161)+':1']}).success,false);
});
test('missing read store reports unknown unread count and email state stays explicit',async()=>{
 const result=await masterNotifications(1,async sql=>{
  if(sql.includes('next_mail_outbox'))return [{id:1,at:'2026-12-09 10:00:00',state:'queued',label:'Email queue record',severity:'info'}];
  if(sql.includes('next_master_notification_reads'))throw Error('no table');
  return [];
 });
 assert.equal(result.unread,null);assert.equal(result.data[0].read,null);assert.match(result.data[0].detail,/not an in-app delivery/);
});
