import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingBackendStatus} from '../lib/gaming-backend-status.mjs';
test('missing worker metadata reports unknown resources and never dispatches',()=>{
 const result=gamingBackendStatus(null,[]);
 assert.equal(result.online,false);assert.equal(result.publication_enabled,false);
 assert.equal(result.worker_actions_executed,false);assert.equal(result.production,null);
 assert.deepEqual(result.jobs,[]);
});
