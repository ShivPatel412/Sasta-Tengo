import test from 'node:test';import assert from 'node:assert/strict';
import {rateLimitBudget} from '../lib/rate-limit.mjs';
import {masterNotifications} from '../lib/master-notifications.mjs';
test('Overview read quotas allow legitimate polling without weakening business writes',()=>{
 assert.equal(rateLimitBudget('master-kpis'),120);assert.equal(rateLimitBudget('master-search'),120);assert.equal(rateLimitBudget('master-notifications'),120);
 assert.equal(rateLimitBudget('contact'),5);assert.equal(rateLimitBudget('login'),10);assert.equal(rateLimitBudget('master-notification-read'),30);
});
test('empty feed still requires real read-state storage before claiming zero unread',async()=>{
 const result=await masterNotifications(1,async sql=>{if(sql.includes('next_master_notification_reads'))throw Error('missing');return []});
 assert.equal(result.unread,null);assert.equal(result.readStateAvailable,false);
});
