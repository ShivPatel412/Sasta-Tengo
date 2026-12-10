import test from 'node:test';
import assert from 'node:assert/strict';
import {collectorHealth,backendHealth} from '../lib/backend-monitoring.mjs';
import {telemetrySnapshot} from '../lib/backend-telemetry.mjs';
test('stale/missing collector never claims GPU or n8n availability',()=>{
 const result=collectorHealth(null);assert.equal(result.fresh,false);assert.equal(result.gpu.available,null);assert.equal(result.n8n.status,'unknown');
});
test('missing database/storage produce bounded sanitized health failures',async()=>{
 const result=await backendHealth({run:async()=>{throw Error('secret fixture must not escape')},readSnapshot:async()=>null,env:{}});
 assert.equal(result.status,'unhealthy');assert(!JSON.stringify(result).includes('secret fixture'));
 assert.equal(result.storage.status,'unavailable');
});
test('telemetry snapshot never retains request bodies or unbounded samples',()=>{
 assert.equal(telemetrySnapshot().scope,'current_application_process');
 assert.equal(telemetrySnapshot().bodies,undefined);
});
