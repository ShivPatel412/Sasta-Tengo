import test from 'node:test';
import assert from 'node:assert/strict';
import {queueView,stageCount} from '../app/dashboard/[[...path]]/gaming-queue.mjs';

const job=(state,extra={})=>({state,actions:[],...extra});

test('a held job stays visible even when the worker can start another job',()=>{
  const held=job('HOLD',{execution_id:'155647'});
  const view=queueView([job('COMPLETED'),held],true);
  assert.deepEqual(view.unresolved,[held]);
  assert.equal(view.startAvailable,true);
  assert.deepEqual(view.kpis,[['Processing',0],['On Hold',1],['Queued',0],['Paused',0]]);
});

test('running takes precedence and unresolved recovery and paused states remain selectable',()=>{
  const jobs=[job('PAUSED'),job('HOLD'),job('RUNNING'),job('CHECKPOINTED'),job('RETRYING'),
    job('FAILED',{actions:['retry']}),job('FAILED'),job('CANCELLED'),job('QUEUED',{started:'2026-12-03'})];
  const view=queueView(jobs,true);
  assert.deepEqual(view.unresolved.map(item=>item.state),['RUNNING','CHECKPOINTED','RETRYING','HOLD','PAUSED','FAILED','QUEUED']);
  assert.equal(view.startAvailable,false);
});

test('pending jobs keep submission order and unavailable telemetry never implies immediate start',()=>{
  const view=queueView([job('QUEUED',{id:'latest'}),job('CONFIRMATION_PENDING',{id:'confirm'}),
    job('PAUSED',{id:'paused'}),job('QUEUED',{id:'oldest'})],true);
  assert.deepEqual(view.upcoming.map(({job,position})=>[job.id,position]),
    [['oldest',1],['paused',null],['confirm',null],['latest',2]]);
  assert.equal(view.startAvailable,false);
  assert.equal(queueView([],false).startAvailable,false);
  assert.equal(queueView([job('CONFIRMATION_PENDING')],true).startAvailable,false);
});

test('overall progress counts resolved stages and excludes disabled delivery',()=>{
  assert.deepEqual(stageCount({stages:{intake:'COMPLETED',download:'SKIPPED',captions:'HOLD',youtube:'DISABLED'}}),
    {done:2,total:3});
});
