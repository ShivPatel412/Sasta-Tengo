import assert from 'node:assert/strict';

const writeBase = process.env.P4_WRITE_URL || 'http://p4-write:3000';
const readBase = process.env.P4_READ_URL || 'http://p4-review:3000';
const sessionCookie = process.env.P4_SESSION_COOKIE;
const origin = process.env.P4_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Session cookie required');
let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const res = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      origin: reqOrigin,
      ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(res.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${res.status}`);
  checks++;
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth & security gates for MD-06 & MD-07
for (const ep of ['admin/gaming-studio-v2', 'admin/gaming-v7-dashboard']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/gaming-studio-v2/sources', 403, {
  reqOrigin: 'https://evil.invalid',
  method: 'POST',
  data: { request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102', youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', rights_confirmed: true }
});
await req('admin/gaming-studio-v2/sources', 503, {
  mode: 'review',
  method: 'POST',
  data: { request_id: '15308ac8-5ec5-45d6-9951-0b63260b8102', youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', rights_confirmed: true }
});

// 2. Stage validated YouTube source without dispatching production jobs
const src1 = (await req('admin/gaming-studio-v2/sources', 201, {
  method: 'POST',
  data: {
    request_id: '15308ac8-5ec5-45d6-9951-0b63260b8111',
    youtube_url: 'https://www.youtube.com/live/dQw4w9WgXcQ',
    source_type: 'youtube_live',
    game_title: 'Valorant',
    notes: 'Staged synthetic source <script>alert(1)</script>',
    rights_confirmed: true
  }
})).body;
assert.equal(src1.dispatch_status, 'staged_only');
assert.equal(src1.dispatch_enabled, false);

// Duplicate video_id returns duplicate:true safely
const srcDup = (await req('admin/gaming-studio-v2/sources', 200, {
  method: 'POST',
  data: {
    request_id: '15308ac8-5ec5-45d6-9951-0b63260b8112',
    youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    rights_confirmed: true
  }
})).body;
assert.equal(srcDup.duplicate, true);

// 3. Controlled Review Queue transitions (HOLD -> APPROVED without real publish)
const reelKey = 'c'.repeat(64);
const revHold = (await req('admin/gaming-studio-v2/reviews', 200, {
  method: 'POST',
  data: {
    reel_key: reelKey,
    job_id: '15308ac8-5ec5-45d6-9951-0b63260b8111',
    title: 'Ace Clutch Highlight <script>alert(1)</script>',
    game_title: 'Valorant',
    platform_target: 'private',
    review_status: 'HOLD',
    review_notes: 'Audio clip needs framing check'
  }
})).body;
assert.equal(revHold.review_status, 'HOLD');
assert.equal(revHold.publication_enabled, false);

// Stale version conflict check
await req('admin/gaming-studio-v2/reviews', 409, {
  method: 'POST',
  data: {
    reel_key: reelKey,
    review_status: 'APPROVED',
    version: 99
  }
});

// Valid transition HOLD -> APPROVED (publication remains blocked)
const revApprove = (await req('admin/gaming-studio-v2/reviews', 200, {
  method: 'POST',
  data: {
    reel_key: reelKey,
    title: 'Ace Clutch Highlight <script>alert(1)</script>',
    game_title: 'Valorant',
    platform_target: 'instagram',
    review_status: 'APPROVED',
    review_notes: 'Reviewed OK; release remains disabled',
    version: revHold.version
  }
})).body;
assert.equal(revApprove.version, 2);
assert.equal(revApprove.publication_enabled, false);

// 4. Read MD-06 Dashboard with synthetic snapshot & filters
const md06 = (await req('admin/gaming-studio-v2?game=Valorant&status=APPROVED', 200)).body;
assert.equal(md06.dispatch_enabled, false);
assert.equal(md06.publication_enabled, false);
assert.ok(md06.overview.sources_total >= 1);
assert.ok(md06.overview.approved_reels >= 1);
assert.equal(md06.analytics.total_views, null, 'Unreported platform views must remain null');
assert.ok(md06.publishing_overview.platforms.instagram.published >= 1);

// 5. Read MD-07 V7 Dashboard + verify worker telemetry, checkpoints, candidates, HOLD preservation
const md07 = (await req('admin/gaming-v7-dashboard', 200)).body;
assert.equal(md07.public_release_enabled, false);
assert.equal(md07.auto_retry_enabled, false);
assert.equal(md07.worker_dispatch_enabled, false);
assert.equal(md07.worker_monitor.status, 'HEALTHY');
assert.equal(md07.worker_monitor.gpu_percent, 71);
assert.equal(md07.readiness.hold_active, true);
assert.ok(md07.pipeline_stages.length === 8);
assert.ok(md07.checkpoints.some(c => c.code === 'R5_SELECTION'));
assert.ok(md07.candidates.some(c => c.candidate_id === 'cand-001'));
assert.ok(md07.errors.some(e => e.code === 'EXHAUSTED' || e.retry_dispatch_enabled === false));

console.log(JSON.stringify({ status: 'PASS', checks, md06Sources: md06.overview.sources_total, md07Jobs: md07.production_jobs.length }));
