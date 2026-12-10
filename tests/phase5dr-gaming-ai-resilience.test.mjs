import test from 'node:test';
import assert from 'node:assert/strict';
import { buildV7Dashboard } from '../lib/md07-v7-dashboard.mjs';
import { isAllowedRuntimeUrl } from '../lib/md12-models.mjs';

test('buildV7Dashboard renders real feed schema cleanly without enabling public release', () => {
  const now = Date.parse('2026-12-10T05:25:00.000Z');
  const snapshot = {
    updated_at: '2026-12-10T05:24:30.000Z',
    source_updated_at: { n8n: '2026-12-10T05:24:30.000Z' },
    automations: {
      gaming_v71: {
        schema: 'v7-dashboard-feed-v1',
        jobs: [
          {
            id: '11111111-1111-4111-a111-111111111111',
            video_id: '6y23cQpanKA',
            state: 'COMPLETED',
            stage: 'completion',
            updated: '2026-12-05T05:39:21.655974+00:00'
          },
          {
            id: '22222222-2222-4222-a222-222222222222',
            video_id: 'FjmYmD4hGfY',
            state: 'CANCELLED',
            stage: 'quality',
            updated: '2026-12-03T10:21:07.669320+00:00'
          }
        ]
      }
    },
    services: [{ name: 'reel-media', state: 'running' }]
  };
  const submissions = [
    { request_id: '11111111-1111-4111-a111-111111111111', video_id: '6y23cQpanKA' },
    { request_id: '22222222-2222-4222-a222-222222222222', video_id: 'FjmYmD4hGfY' }
  ];

  const view = buildV7Dashboard({ snapshot, submissions, now });
  assert.equal(view.schema, 'md07-v7-dashboard-v1');
  assert.equal(view.public_release_enabled, false);
  assert.equal(view.worker_dispatch_enabled, false);
  const pubGate = view.pipeline_stages.find(s => s.key === 'publication');
  assert.equal(pubGate.state, 'DISABLED');
  assert.equal(view.worker_monitor.status, 'HEALTHY');
  assert.equal(view.analytics.v71_jobs_total, 2);
  assert.equal(view.readiness.hold_active, true);
});

test('MD-12 local AI runtime destination guard rejects public/unlisted URLs cleanly when unconfigured', () => {
  assert.equal(isAllowedRuntimeUrl('http://127.0.0.1:11434', {}), true);
  assert.equal(isAllowedRuntimeUrl('http://192.168.1.50:11434', { AI_RUNTIME_ALLOWLIST: '' }), false);
  assert.equal(isAllowedRuntimeUrl('http://169.254.169.254/latest', { AI_RUNTIME_ALLOWLIST: 'http://169.254.169.254' }), false);
  assert.equal(isAllowedRuntimeUrl('https://api.openai.com/v1', { AI_RUNTIME_ALLOWLIST: 'https://api.openai.com' }), false);
});
