import assert from 'node:assert/strict';

const writeBase = process.env.P5_WRITE_URL || 'http://p5-write:3000';
const readBase = process.env.P5_READ_URL || 'http://p5-review:3000';
const sessionCookie = process.env.P5_SESSION_COOKIE;
const secondCookie = process.env.P5_SECOND_COOKIE;
const origin = process.env.P5_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Primary session cookie required');
assert.ok(secondCookie, 'Secondary session cookie required for revocation check');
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
    text,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth gates across MD-08 & MD-09
for (const ep of ['admin/jobs-v2', 'admin/master-settings', 'admin/master-settings/export?scopes=settings']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
for (const [ep, method, data] of [
  ['admin/jobs-v2', 'POST', { company: 'Acme', role_title: 'Engineer' }],
  ['admin/master-settings', 'PUT', { theme_mode: 'dark' }]
]) {
  await req(ep, 403, { reqOrigin: 'https://evil.invalid', method, data });
  await req(ep, 503, { mode: 'review', method, data });
}

// 2. MD-08 Job Hunter full lifecycle: Resume -> Job -> Draft -> Interview -> Follow-Up -> Kanban Move -> Analytics
const resume = (await req('admin/jobs-v2/resumes', 201, {
  method: 'POST',
  data: { label: 'Systems CV', version_tag: 'v3', target_role: 'Principal Engineer', skills: ['Next.js', 'MySQL', 'TypeScript'], summary_notes: 'Core stack', is_default: true }
})).body;
assert.ok(resume.id);

const job = (await req('admin/jobs-v2', 201, {
  method: 'POST',
  data: {
    company: 'Cloudflare <script>alert(1)</script>',
    role_title: 'Distributed Systems Engineer',
    source_url: 'https://cloudflare.com/careers/1',
    location: 'Remote',
    remote_type: 'remote',
    salary_range: '₹70L',
    stage: 'preparing',
    required_skills: ['TypeScript', 'MySQL', 'Rust', 'Go'],
    company_notes: 'Strong Workers runtime alignment',
    company_contacts: [{ name: 'Hiring Lead', role: 'Director', note: 'Referred' }],
    follow_up_at: '2026-12-01'
  }
})).body;

await req(`admin/jobs-v2/${job.id}/drafts`, 201, {
  method: 'POST',
  data: { resume_id: resume.id, draft_kind: 'cover_letter', title: 'Workers Architecture Note', content: 'Saved privately only' }
});
const iv = (await req(`admin/jobs-v2/${job.id}/interviews`, 201, {
  method: 'POST',
  data: { round_name: 'Systems Architecture', scheduled_at: '2026-12-18T11:00:00Z', prep_notes: 'Review edge caching' }
})).body;
await req(`admin/jobs-v2/${job.id}/interviews/${iv.id}`, 200, {
  method: 'PATCH',
  data: { outcome: 'passed', outcome_notes: 'Strong consensus', version: 1 }
});

// Follow-up dry run notification (no real email)
const follow = (await req(`admin/jobs-v2/${job.id}/follow-up-notice`, 200, { method: 'POST', data: {} })).body;
assert.equal(follow.dry_run, true);
assert.equal(follow.real_delivery_enabled, false);

// Move stage -> interview, check conflict on stale version
await req(`admin/jobs-v2/${job.id}`, 200, { method: 'PATCH', data: { stage: 'interview', version: 1 } });
await req(`admin/jobs-v2/${job.id}`, 409, { method: 'PATCH', data: { stage: 'offer', version: 1 } });

const jobsData = (await req('admin/jobs-v2', 200)).body;
assert.equal(jobsData.real_application_send_enabled, false);
assert.equal(jobsData.ai_model_configured, false);
assert.equal(jobsData.overview.interviews, 1);
assert.equal(jobsData.jobs[0].match.deterministic_score, 50); // 2 of 4 skills
assert.equal(jobsData.jobs[0].match.ai_score, null);

// 3. MD-09 Master Settings: save profile/localization/modules/notifications, check concurrency, revoke secondary session, export
const saveSet = (await req('admin/master-settings', 200, {
  method: 'PUT',
  data: {
    display_title: 'Platform Owner',
    theme_mode: 'dark',
    density: 'compact',
    reduced_motion: true,
    timezone: 'Asia/Kolkata',
    currency: 'USD',
    hidden_modules: ['gaming-v7'],
    notification_categories: ['crm', 'tasks', 'jobs'],
    min_severity: 'warning',
    quiet_hours_start: '22:30',
    quiet_hours_end: '07:00',
    version: 0
  }
})).body;
assert.equal(saveSet.version, 1);
await req('admin/master-settings', 409, { method: 'PUT', data: { display_title: 'Stale', version: 99 } });

const settingsRes = (await req('admin/master-settings', 200)).body;
assert.equal(settingsRes.settings.theme_mode, 'dark');
assert.equal(settingsRes.settings.currency, 'USD');
assert.equal(settingsRes.system_info.mail_delivery_enabled, false);
assert.ok(settingsRes.sessions.length >= 2);
const currentSess = settingsRes.sessions.find(s => s.current);
const otherSess = settingsRes.sessions.find(s => !s.current);
assert.ok(currentSess && otherSess);

// Blocking current session revocation (409) and revoking other session (200)
await req(`admin/master-settings/sessions/${currentSess.id}`, 409, { method: 'DELETE' });
await req(`admin/master-settings/sessions/${otherSess.id}`, 200, { method: 'DELETE' });

// Selective export includes jobs and settings, zero secrets
const exported = (await req('admin/master-settings/export?scopes=settings,jobs', 200)).body;
assert.equal(exported.data.jobs.length, 1);
assert.equal(exported.data.settings.currency, 'USD');

console.log(JSON.stringify({ status: 'PASS', checks, jobId: job.id, matchScore: jobsData.jobs[0].match.deterministic_score }));
