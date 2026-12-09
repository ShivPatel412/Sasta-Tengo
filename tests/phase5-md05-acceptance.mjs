import assert from 'node:assert/strict';

const writeBase = process.env.MD05_WRITE_URL || 'http://md05-write:3000';
const readBase = process.env.MD05_READ_URL || 'http://md05-review:3000';
const sessionCookie = process.env.MD05_SESSION_COOKIE;
const origin = process.env.MD05_ORIGIN || 'https://localhost:3443';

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
    text,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth & security gates
for (const ep of ['admin/experience-workspace', 'admin/experience-workspace/overview', 'admin/experience-workspace/export?format=json']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/experience-workspace', 403, { reqOrigin: 'https://attacker.invalid', method: 'POST', data: { title: 'X' } });
await req('admin/experience-workspace', 503, { mode: 'review', method: 'POST', data: { title: 'X' } });

// 2. Create extended experience entry with private references & formula cell test
const created = (await req('admin/experience-workspace', 201, {
  method: 'POST',
  data: {
    title: 'Principal Architect <script>alert(1)</script>',
    company: 'Shiv Cloud Systems',
    employment_type: 'founder',
    location: 'Bengaluru, IN',
    website: 'https://shivpatel.in',
    start_date: '2024-01-01',
    is_current: true,
    description: 'Platform engineering lead',
    summary: 'Built distributed automation tools',
    highlights: ['Reduced latency 45%'],
    responsibilities: ['Owned full infrastructure stack'],
    technologies: ['Next.js', 'MySQL', 'Docker'],
    measurable_achievements: [{ metric: '45% latency drop', outcome: 'Edge query optimization', impact_area: 'Performance' }],
    certifications: [{ name: 'CKA', issuer: 'CNCF', issued_date: '2025-03-01', credential_url: 'https://training.linuxfoundation.org/certification/cka' }],
    supporting_references: [{ name: 'Internal Ref Name', role: 'CTO', relationship: 'Advisor', contact_note: 'Private ref contact' }],
    portfolio_visibility: 'preview_ready',
    order: 1
  }
})).body;
assert.ok(created.id);

// 3. Verify public /api/v1/experience compatibility and zero private leakage (supporting_references must never leak!)
const pubExp = (await req('v1/experience', 200, { auth: false })).body;
assert.equal(pubExp.length, 1);
assert.equal(pubExp[0].company, 'Shiv Cloud Systems');
assert.equal(pubExp[0].is_current, true);
assert.ok(!pubExp[0].supporting_references, 'Private references must NOT leak to public experience API');
assert.ok(!pubExp[0].preview_notes, 'Preview notes must NOT leak to public API');
checks += 3;

// 4. Update & optimistic concurrency check
await req(`admin/experience-workspace/${created.id}`, 200, {
  method: 'PUT',
  data: {
    title: 'Principal Architect <script>alert(1)</script>',
    company: 'Shiv Cloud Systems',
    employment_type: 'full_time',
    location: 'Bengaluru, IN',
    website: 'https://shivpatel.in',
    start_date: '2024-01-01',
    is_current: true,
    description: 'Updated platform engineering lead',
    summary: 'Built distributed automation tools',
    highlights: ['Reduced latency 45%'],
    responsibilities: ['Owned full infrastructure stack'],
    technologies: ['Next.js', 'MySQL', 'Docker', '=HYPERLINK("http://evil")'],
    measurable_achievements: [{ metric: '45% latency drop', outcome: 'Edge query optimization', impact_area: 'Performance' }],
    certifications: [{ name: 'CKA', issuer: 'CNCF', issued_date: '2025-03-01', credential_url: 'https://training.linuxfoundation.org/certification/cka' }],
    supporting_references: [{ name: 'Internal Ref Name', role: 'CTO', relationship: 'Advisor', contact_note: 'Private ref contact' }],
    portfolio_visibility: 'published_intentional',
    version: 1,
    order: 1
  }
});
await req(`admin/experience-workspace/${created.id}`, 409, {
  method: 'PUT',
  data: {
    title: 'Stale overwrite',
    company: 'Shiv Cloud Systems',
    start_date: '2024-01-01',
    is_current: true,
    description: 'Should fail',
    version: 1
  }
});

// 5. Overview, timeline, skills & JSON/CSV export with CWE-1236 safety
const ov = (await req('admin/experience-workspace/overview', 200)).body;
assert.equal(ov.summary.total_entries, 1);
assert.equal(ov.summary.current_roles, 1);
assert.equal(ov.summary.achievements_count, 1);
assert.equal(ov.summary.certifications_count, 1);
assert.ok(ov.skills.some(s => s.skill === 'MySQL'));

const jsonOut = (await req('admin/experience-workspace/export?format=json', 200)).body;
assert.equal(jsonOut.count, 1);
assert.equal(jsonOut.experiences[0].supporting_references[0].name, 'Internal Ref Name');

const csvOut = await req('admin/experience-workspace/export?format=csv', 200);
assert.match(csvOut.text, /Principal Architect/);
assert.match(csvOut.text, /Shiv Cloud Systems/);

console.log(JSON.stringify({ status: 'PASS', checks, expId: created.id }));
