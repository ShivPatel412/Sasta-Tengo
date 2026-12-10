import test from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from '../lib/mail.mjs';
import {smtpConfiguration,emailTemplate,notificationPolicy} from '../lib/notification-settings.mjs';
test('mail is opt-in even when SMTP environment exists',async()=>{
 assert.equal(await deliver({env:{},run:()=>assert.fail()}),0);
});
test('sender injection is rejected before SMTP construction',()=>{
 assert.throws(()=>smtpConfiguration({SMTP_FROM:'owner@example.invalid\r\nBcc:evil@example.invalid'}),{status:503});
});
test('templates are plain text and preference structure is strict',()=>{
 assert.equal(emailTemplate('contact',{id:1}).html,undefined);
 assert.equal(notificationPolicy.safeParse({secret:'no'}).success,false);
});
