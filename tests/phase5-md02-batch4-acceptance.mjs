import assert from 'node:assert/strict';

const writeBase = process.env.B4_WRITE_URL || 'http://md02-b4-write:3000';
const readBase = process.env.B4_READ_URL || 'http://md02-b4-review:3000';
const sessionCookie = process.env.B4_SESSION_COOKIE;
const origin = process.env.B4_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Session cookie required');
let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const response = await fetch(`${base}/api/admin/${path}`, {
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

// 1. Auth, origin & read-only enforcement
await req('crm-analytics', 401, { auth: false });
await req('crm-csv/export?entity=leads', 401, { auth: false });
await req('crm-csv/import', 401, { auth: false, method: 'POST', data: {} });
await req('crm-csv/import', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: {} });
await req('crm-csv/import', 503, {
  mode: 'review',
  method: 'POST',
  data: { entity: 'leads', csvText: 'title\nA', mode: 'commit', confirmImport: true }
});

// 2. Analytics real DB data & date filters
const analytics = await req('crm-analytics', 200);
assert.match(analytics.body.revenue_disclaimer, /not collected/i);
assert.ok(analytics.body.leads.total >= 2);
assert.ok(analytics.body.estimated_deal_values.length >= 1);
assert.ok(analytics.body.appointments.total >= 1);
assert.ok(analytics.body.submission_trends.length >= 1);
assert.match(analytics.headers.get('cache-control') || '', /private.*no-store/);
checks += 6;

const emptyRange = await req('crm-analytics?from=2099-01-01&to=2099-01-02', 200);
assert.equal(emptyRange.body.leads.total, 0);
await req('crm-analytics?from=2026-02-30', 422);
checks += 1;

// 3. CSV preview, validation, duplicate warning & commit
const csvPayload = 'deal,cat,val,cur\nSeeded Batch4 Lead,Web,5000,INR\nImported Deal One,SaaS,12000,USD\n=Bad Formula,Web,-5,ZZZ';
const preview = await req('crm-csv/import', 200, {
  method: 'POST',
  data: { entity: 'leads', csvText: csvPayload, mapping: { title: 'deal', category: 'cat', estimated_value: 'val', currency: 'cur' }, mode: 'preview' }
});
assert.equal(preview.body.totalRows, 3);
assert.equal(preview.body.validCount, 2);
assert.equal(preview.body.invalidCount, 1);
assert.equal(preview.body.duplicateCount, 1);
checks += 4;

// Unconfirmed commit rejected
await req('crm-csv/import', 422, {
  method: 'POST',
  data: { entity: 'leads', csvText: csvPayload, mapping: { title: 'deal', category: 'cat', estimated_value: 'val', currency: 'cur' }, mode: 'commit', confirmImport: false }
});

// Confirmed commit skipping duplicates & invalid
const committed = await req('crm-csv/import', 201, {
  method: 'POST',
  data: {
    entity: 'leads',
    csvText: csvPayload,
    mapping: { title: 'deal', category: 'cat', estimated_value: 'val', currency: 'cur' },
    mode: 'commit',
    confirmImport: true,
    skipDuplicates: true,
    skipInvalid: true
  }
});
assert.equal(committed.body.importedCount, 1);
assert.equal(committed.body.skippedDuplicates, 1);
assert.equal(committed.body.skippedInvalid, 1);
checks += 3;

// 4. CSV export with formula injection protection
const exported = await req('crm-csv/export?entity=leads', 200);
assert.match(exported.headers.get('content-type') || '', /text\/csv/);
assert.ok(exported.text.includes("'=FormulaLead"));
assert.ok(exported.text.includes('Imported Deal One'));
checks += 3;

console.log(`${checks} Batch 4 HTTP checks passed.`);
