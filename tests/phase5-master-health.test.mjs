import test from 'node:test';
import assert from 'node:assert/strict';
import {masterHealthView} from '../lib/master-health-view.mjs';
const now=Date.parse('2026-12-09T06:00:00Z');
const snapshot={checked_at:new Date(now).toISOString(),status:'degraded',resources:{cpu:{process_percent:120},memory:{reported_os_total:100,reported_os_free:40,process:{rss:20}}},storage:{total_bytes:200,free_bytes:50,status:'available'},collector:{fresh:true,gpu:{available:true,used_mib:250,total_mib:1000},n8n:{status:'reported_online'}},database:{status:'available'},application:{status:'running'},alerts:['COLLECTOR_STALE','secret']};
test('health projection preserves source scopes and valid capacity values',()=>{
 const v=masterHealthView(snapshot,now);assert.equal(v.cpu,120);assert.equal(v.memory.percent,60);assert.equal(v.storage.percent,75);assert.equal(v.gpu.percent,25);assert.deepEqual(v.alerts,['COLLECTOR_STALE']);assert.equal(v.services.at(-1).status,'unknown');
});
test('stale, missing or invalid metrics never become zero or healthy',()=>{
 const stale=masterHealthView(snapshot,now+120000);assert.equal(stale.status,'unknown');assert.equal(stale.cpu,null);assert.equal(stale.gpu,null);
 assert.equal(masterHealthView({...snapshot,collector:{fresh:false,gpu:snapshot.collector.gpu}},now).gpu,null);
 assert.equal(masterHealthView({...snapshot,storage:{total_bytes:10,free_bytes:20}},now).storage,null);
});
