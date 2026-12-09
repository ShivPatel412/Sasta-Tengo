import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildV7Dashboard } from '../lib/md07-v7-dashboard.mjs';

test('md07 distinguishes OFFLINE, STALE (>120s), and HEALTHY worker states and keeps HOLD gates', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const offline = buildV7Dashboard({ snapshot: null, now });
  assert.equal(offline.worker_monitor.status, 'OFFLINE');
  assert.equal(offline.worker_monitor.gpu_percent, null);
  assert.equal(offline.public_release_enabled, false);
  assert.equal(offline.auto_retry_enabled, false);
  assert.equal(offline.readiness.hold_active, true);

  const stale = buildV7Dashboard({
    snapshot: {
      updated_at: '2026-12-09T11:50:00Z',
      source_updated_at: { n8n: '2026-12-09T11:50:00Z' },
      n8n: { workflows: [] },
      automations: {
        gaming_v71: { schema: 'v7-dashboard-feed-v1', jobs: [], health: { gpu_percent: 42 } },
        gaming_v7: { schema: 'v7-production-progress-v1', updated_utc: '2026-12-09T11:50:00Z', jobs: [], upstream: { export_gate: 'WAITING_EXPORT' } }
      }
    },
    now
  });
  assert.equal(stale.worker_monitor.status, 'STALE');
  assert.equal(stale.worker_monitor.gpu_percent, null);
  assert.equal(stale.readiness.hold_active, true);

  const healthy = buildV7Dashboard({
    snapshot: {
      updated_at: '2026-12-09T11:59:30Z',
      source_updated_at: { n8n: '2026-12-09T11:59:30Z' },
      n8n: { workflows: [] },
      services: [{ name: 'n8n', state: 'running' }],
      automations: {
        gaming_v71: {
          schema: 'v7-dashboard-feed-v1',
          health: { gpu_percent: 65, gpu_used_mib: 6144, gpu_total_mib: 10240, ram_used: 16, ram_total: 64 },
          jobs: [{ id: '15308ac8-5ec5-45d6-9951-0b63260b8102', video_id: 'dQw4w9WgXcQ', state: 'CHECKPOINTED', stage: 'quality', duration_ms: 42000, actions: ['retry'], stages: { intake: 'COMPLETED', quality: 'RUNNING' }, metrics: { highlights: 2, rendered: 1, approved: 1 } }]
        },
        gaming_v7: {
          schema: 'v7-production-progress-v1',
          updated_utc: '2026-12-09T11:59:30Z',
          jobs: [{ id: 'a'.repeat(64), mode: 'real', status: 'EXHAUSTED', stage: 'production_qa_started', expected_frames: 3600, completed_frames: 1800, quality_status: 'FAIL', error: 'FRAME_CHECK_FAIL' }],
          upstream: { analysis_total: 10, analysis_complete: 8, approved_candidates: 2, emotional_analysis_status: 'REVIEW_REQUIRED', export_gate: 'WAITING_EXPORT' },
          recovery: { schema: 'v7-recovery-progress-v1', source_sha256: 'b'.repeat(64), initial_emotional: { outcomes: { REJECTED: 3 } }, R2: { total: 1, technically_recovered: 1 }, R5: { status: 'DRAFT_REVIEW_REQUIRED' } }
        }
      }
    },
    submissions: [{ request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102', video_id: 'dQw4w9WgXcQ', state: 'V71_ACCEPTED' }],
    now
  });
  assert.equal(healthy.worker_monitor.status, 'HEALTHY');
  assert.equal(healthy.worker_monitor.gpu_percent, 65);
  assert.equal(healthy.analytics.v7_real_total, 1);
  assert.equal(healthy.analytics.rejected_candidates, 3);
  assert.ok(healthy.errors.some(e => e.code === 'FRAME_CHECK_FAIL' || e.code === 'EXHAUSTED'));
  assert.equal(healthy.readiness.hold_active, true);
  assert.equal(healthy.public_release_enabled, false);
});

test('md07 API route enforces admin auth, rate limit, GET-only read safety, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/gaming-v7-dashboard/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
  assert.ok(!src.includes('POST'), 'MD-07 read-only telemetry endpoint must not mutate or dispatch');
});
