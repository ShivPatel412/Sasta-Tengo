import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareJob} from '../lib/job-hunter-actions.mjs';
test('preparation supports drafts only and never application submission',async()=>{
 await assert.rejects(prepareJob({job_id:'00000000-0000-4000-8000-000000000001',skill:'submit'}),{name:'ZodError'});
});
test('missing integration configuration rejects without dispatch',async()=>{
 await assert.rejects(prepareJob({job_id:'00000000-0000-4000-8000-000000000001',skill:'resume'},{env:{},send:()=>assert.fail()}),{status:503});
});
