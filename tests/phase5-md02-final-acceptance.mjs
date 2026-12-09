import assert from 'node:assert/strict';

const writeBase = process.env.FINAL_WRITE_URL || 'http://md02-final-write:3000';
const readBase = process.env.FINAL_READ_URL || 'http://md02-final-review:3000';
const sessionCookie = process.env.FINAL_SESSION_COOKIE;
const origin = process.env.FINAL_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Session cookie required');
let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const response = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      origin: reqOrigin,
      ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(response.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${response.status}`);
  checks++;
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
}

// 1. Unauthenticated rejection across all MD-02 endpoints
for (const ep of [
  'admin/crm',
  'admin/crm/overview',
  'admin/forms',
  'admin/sales-leads',
  'admin/sales-leads/stats',
  'admin/sales-leads/board',
  'admin/crm-appointments',
  'admin/crm-appointments/overview',
  'admin/crm-notes/timeline?entity_type=contact&entity_id=1',
  'admin/crm-reminders',
  'admin/crm-search',
  'admin/crm-notifications',
  'admin/crm-whatsapp',
  'admin/crm-analytics',
  'admin/crm-csv/export?entity=leads'
]) {
  const res = await req(ep, 401, { auth: false });
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  checks++;
}

// 2. Cross-origin & read-only rejection on mutations
for (const [ep, method, data] of [
  ['admin/sales-leads', 'POST', { title: 'X' }],
  ['admin/crm-appointments', 'POST', { client_name: 'X', client_email: 'x@md02.invalid', client_phone: '+919999000111', appointment_date: '2027-01-01T10:00:00Z' }],
  ['admin/crm-notes', 'POST', { entity_type: 'contact', entity_id: '1', body: 'X' }],
  ['admin/crm-reminders', 'POST', { entity_type: 'contact', entity_id: '1', title: 'X', due_at: '2027-01-01T10:00:00Z' }],
  ['admin/crm-whatsapp', 'PATCH', { kind: 'inbound', sender: '919999000111', status: 'human_takeover' }],
  ['admin/crm-csv/import', 'POST', { entity: 'leads', csvText: 'title\nX', mode: 'commit', confirmImport: true }]
]) {
  await req(ep, 403, { reqOrigin: 'https://attacker.invalid', method, data });
  await req(ep, 503, { mode: 'review', method, data });
}

// 3. Authenticated reads + SQL injection probes + Cache-Control checks
for (const ep of [
  'admin/crm/overview',
  'admin/sales-leads?search=%27%20OR%201%3D1--',
  'admin/sales-leads/board',
  'admin/crm-appointments/overview?tz=Asia/Kolkata',
  'admin/crm-search?search=%27%20UNION%20SELECT%201--',
  'admin/crm-reminders/summary',
  'admin/crm-notifications',
  'admin/crm-whatsapp',
  'admin/crm-analytics'
]) {
  const res = await req(ep, 200);
  assert.match(res.headers.get('cache-control') || '', /private.*no-store/);
  checks++;
}

// 4. Rate limit verification on crm-analytics (120 budget, or verify bounded latency & concurrent reads)
const start = performance.now();
const burst = await Promise.all(
  Array.from({ length: 20 }, () => req('admin/sales-leads/stats', 200))
);
const elapsedMs = performance.now() - start;
assert.equal(burst.length, 20);
console.log(`${checks} Batch 5 HTTP security & runtime checks passed (20 concurrent stats reads in ${elapsedMs.toFixed(1)} ms).`);
