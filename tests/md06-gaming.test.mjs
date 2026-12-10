import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildStudioDashboard,
  classifyPlatformState,
  reelReviewSchema,
  stagedSourceSchema
} from '../lib/md06-gaming.mjs';

test('md06 source and review schemas validate URLs, rights confirmation, and supported states', () => {
  const validSource = stagedSourceSchema.parse({
    request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102',
    youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    source_type: 'youtube_video',
    game_title: 'Valorant',
    rights_confirmed: true
  });
  assert.equal(validSource.source_type, 'youtube_video');

  assert.equal(stagedSourceSchema.safeParse({
    request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102',
    youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    rights_confirmed: false
  }).success, false);

  for (const status of ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'HOLD']) {
    assert.equal(reelReviewSchema.safeParse({
      reel_key: 'a'.repeat(64),
      review_status: status
    }).success, true);
  }
  assert.equal(reelReviewSchema.safeParse({
    reel_key: 'a'.repeat(64),
    review_status: 'PUBLISHED_NOW'
  }).success, false);
});

test('md06 dashboard aggregates metrics truthfully without fabricating unavailable stats', () => {
  const dash = buildStudioDashboard({
    snapshot: null,
    submissions: [{ request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102', video_id: 'dQw4w9WgXcQ', state: 'V71_PENDING', created_at: '2026-12-09T10:00:00Z' }],
    stagedSources: [{ id: 1, video_id: 'abc123def45', source_url: 'https://www.youtube.com/watch?v=abc123def45', source_type: 'youtube_live', game_title: 'Apex', notes: '', dispatch_status: 'staged_only', created_at: '2026-12-09T10:00:00Z' }],
    reviews: [{ id: 2, reel_key: 'b'.repeat(64), job_id: 'j1', title: 'Clutch clip', game_title: 'Valorant', platform_target: 'private', review_status: 'HOLD', review_notes: 'Needs check', version: 1 }],
    filters: { status: 'HOLD' }
  });
  assert.equal(dash.dispatch_enabled, false);
  assert.equal(dash.publication_enabled, false);
  assert.equal(dash.overview.sources_total, 2);
  assert.equal(dash.overview.hold_reels, 1);
  assert.equal(dash.overview.failed_jobs, null);
  assert.equal(dash.analytics.total_views, null);
  assert.equal(dash.reels.length, 1);

  assert.equal(classifyPlatformState({ instagram: { url: 'https://instagram.com/reel/1' } }, 'instagram'), 'published');
  assert.equal(classifyPlatformState({ schedule: [{ platform: 'youtube' }] }, 'youtube'), 'scheduled');
  assert.equal(classifyPlatformState({ render_status: 'PRIVATE_RENDERED' }, 'instagram'), 'private');
  assert.equal(classifyPlatformState({}, 'youtube'), 'unknown');
});

test('md06 API route enforces auth, sameOrigin, writable gate, rate limit, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/gaming-studio-v2/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /sameOrigin\(request\)/);
  assert.match(src, /assertWritable\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
});
