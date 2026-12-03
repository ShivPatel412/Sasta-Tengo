import test from 'node:test';
import assert from 'node:assert/strict';
import {gamingWorkspace} from '../lib/gaming-v71.mjs';

test('preserves a quality HOLD while displaying measured visual batches and separate audio repair',()=>{
  const id='12345678-aaaa-bbbb-cccc-123456789abc';
  const video_id='HnRNXGKqNIE';
  const stamp='2026-12-03T20:00:00Z';
  const [job]=gamingWorkspace({updated_at:stamp,automations:{gaming_v71:{
    schema:'v7-dashboard-feed-v1',jobs:[{id,video_id,title:'Source title',state:'HOLD',stage:'quality',caption_mode:'none',
      code:'INDEPENDENT_AUDIO_SEMANTICS_UNVERIFIED',recovery_attempts:0,audio_repair_attempts:1,
      audio_repair_status:'DIAGNOSTIC_ONLY',audio_blockers:['INSUFFICIENT_MODEL_CALIBRATION','/private/path'],
      metrics:{quality_visual_batches_completed:4,quality_visual_batches_planned:4}}]
  }}},[{request_id:id,video_id}],Date.parse(stamp)).jobs;
  assert.equal(job.title,'Source title');
  assert.equal(job.state,'HOLD');
  assert.equal(job.code,'INDEPENDENT_AUDIO_SEMANTICS_UNVERIFIED');
  assert.equal(job.caption_mode,'none');
  assert.equal(job.recovery_attempts,0);
  assert.equal(job.audio_repair_attempts,1);
  assert.equal(job.metrics.quality_visual_batches_completed,4);
  assert.equal(job.metrics.quality_visual_batches_planned,4);
  assert.deepEqual(job.audio_blockers,['INSUFFICIENT_MODEL_CALIBRATION']);
});
