import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingIntakeEnabled} from '../lib/gaming-access.mjs';

test('intake requires explicit capability and valid controller credential',()=>{
 const key='a'.repeat(40);
 assert.equal(gamingIntakeEnabled({STUDIO_INTAKE_ENABLED:'1',STUDIO_N8N_WEBHOOK_KEY:key,MIGRATION_READ_ONLY:'1'}),true);
 for(const env of [
  {STUDIO_N8N_WEBHOOK_KEY:key},
  {STUDIO_INTAKE_ENABLED:'0',STUDIO_N8N_WEBHOOK_KEY:key},
  {STUDIO_INTAKE_ENABLED:'1'},
  {STUDIO_INTAKE_ENABLED:'1',STUDIO_N8N_WEBHOOK_KEY:'short'},
  {STUDIO_INTAKE_ENABLED:'1',STUDIO_N8N_WEBHOOK_KEY:key+'\n'}
 ])assert.equal(gamingIntakeEnabled(env),false);
});
test('intake capability does not change global read-only or publication settings',()=>{
 const env={MIGRATION_READ_ONLY:'1',PUBLISHING_ENABLED:'0',STUDIO_INTAKE_ENABLED:'1',STUDIO_N8N_WEBHOOK_KEY:'x'.repeat(40)};
 const original={...env};
 assert.equal(gamingIntakeEnabled(env),true);
 assert.deepEqual(env,original);
});
