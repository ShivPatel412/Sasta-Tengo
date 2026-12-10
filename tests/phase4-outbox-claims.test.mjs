import test from 'node:test';
import assert from 'node:assert/strict';
import {enqueue} from '../lib/mail.mjs';
test('one durable enqueue claim yields one outbox row and duplicate does not enqueue',async()=>{
 const claims=new Set(),rows=[];
 const connection={execute:async(sql,args)=>{
  if(sql.startsWith('INSERT IGNORE INTO next_mail_dedup')){
   const key=args.join(':');if(claims.has(key))return[{affectedRows:0}];claims.add(key);return[{affectedRows:1}];
  }
  if(sql.startsWith('INSERT INTO next_mail_outbox')){rows.push(args);return[{affectedRows:1}];}
  assert.fail('Unexpected synthetic query');
 }};
 await enqueue('contact','1',connection);await enqueue('contact','1',connection);
 assert.deepEqual(rows,[['contact','1']]);
});
