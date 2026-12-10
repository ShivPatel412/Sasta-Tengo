import assert from 'node:assert/strict';

const writeBase = process.env.SALES_APP_WRITE_URL || 'http://md02-05-write:3000';
const readBase = process.env.SALES_APP_READ_URL || 'http://md02-05-review:3000';
const sessionCookie = process.env.SALES_SESSION_COOKIE;
const origin = process.env.SALES_APP_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Synthetic session cookie required');

let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const headers = {
    origin: reqOrigin,
    ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
    ...(data !== undefined ? { 'content-type': 'application/json' } : {})
  };
  const response = await fetch(`${base}/api/admin/${path}`, {
    method,
    headers,
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(response.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${response.status}`);
  checks++;
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

// 1. Unauthenticated rejections
for (const path of ['sales-leads', 'sales-leads/stats', 'sales-leads/contacts', 'sales-leads/submissions']) {
  await req(path, 401, { auth: false });
}
await req('sales-leads', 401, { auth: false, method: 'POST', data: { title: 'Unauth' } });

// 2. Same-origin and read-only enforcement
await req('sales-leads', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'Evil' } });
await req('sales-leads', 503, { mode: 'review', method: 'POST', data: { title: 'Review' } });
await req('sales-leads/convert', 503, { mode: 'review', method: 'POST', data: { title: 'Review', resource: 'contacts', record_id: '1' } });

// 3. Input validation
await req('sales-leads', 422, { method: 'POST', data: { title: 'Bad currency', currency: 'ZZZ' } });
await req('sales-leads', 422, { method: 'POST', data: { title: 'Negative', estimated_value: '-10' } });
await req('sales-leads/not-a-uuid', 422);

// 4. Searchable contacts & submissions
const contactsRes = await req('sales-leads/contacts?search=Manual', 200);
assert.ok(contactsRes.body.data.length >= 1);
const contactId = contactsRes.body.data[0].id;
checks++;

const subsRes = await req('sales-leads/submissions?resource=contacts&search=Submitter', 200);
assert.ok(subsRes.body.data.length >= 1);
const subId = subsRes.body.data[0].record_id;
checks++;

// 5. Create manual lead & duplicate warning
const created = await req('sales-leads', 201, {
  method: 'POST',
  data: {
    title: 'HTTP Test Deal',
    category: 'Platform',
    contact_id: contactId,
    estimated_value: '25000',
    currency: 'USD',
    expected_close_date: '2027-03-15'
  }
});
assert.equal(created.body.version, 1);
checks++;

await req('sales-leads', 409, {
  method: 'POST',
  data: { title: 'HTTP Test Deal', contact_id: contactId }
});

const dupCreated = await req('sales-leads', 201, {
  method: 'POST',
  data: { title: 'HTTP Test Deal', confirmDuplicate: true }
});
assert.ok(dupCreated.body.id);
checks++;

// 6. Readback, partial PUT preservation, optimistic concurrency & stage move
const fetched = await req(`sales-leads/${created.body.id}`, 200);
assert.equal(fetched.body.estimated_value, '25000.00');
assert.equal(fetched.body.contact_id, contactId);
assert.match(fetched.headers.get('cache-control') || '', /private.*no-store/);
checks += 3;

const updated = await req(`sales-leads/${created.body.id}`, 200, {
  method: 'PUT',
  data: { title: 'HTTP Test Deal Updated', version: 1 }
});
assert.equal(updated.body.version, 2);
checks++;

const afterPut = await req(`sales-leads/${created.body.id}`, 200);
assert.equal(afterPut.body.category, 'Platform');
assert.equal(afterPut.body.currency, 'USD');
assert.equal(afterPut.body.contact_id, contactId);
checks += 3;

await req(`sales-leads/${created.body.id}/stage`, 409, {
  method: 'PATCH',
  data: { stage: 'won', version: 1 }
});

const moved = await req(`sales-leads/${created.body.id}/stage`, 200, {
  method: 'PATCH',
  data: { stage: 'proposal_sent', version: 2 }
});
assert.equal(moved.body.version, 3);
assert.equal(moved.body.stage, 'proposal_sent');
checks += 2;

// 7. Submission conversion & duplicate conversion protection
const converted = await req('sales-leads/convert', 201, {
  method: 'POST',
  data: {
    title: 'Converted HTTP Opportunity',
    resource: 'contacts',
    record_id: subId,
    estimated_value: '90000.00',
    currency: 'INR'
  }
});
assert.ok(converted.body.id);
checks++;

await req('sales-leads/convert', 409, {
  method: 'POST',
  data: {
    title: 'Converted Duplicate',
    resource: 'contacts',
    record_id: subId
  }
});

const sources = await req(`sales-leads/${converted.body.id}/sources`, 200);
assert.equal(sources.body.length, 1);
assert.equal(sources.body[0].record_id, subId);
checks += 2;

const activity = await req(`sales-leads/${created.body.id}/activity`, 200);
assert.ok(activity.body.some(e => e.event_type === 'lead_created'));
assert.ok(activity.body.some(e => e.event_type === 'stage_changed'));
checks += 2;

const stats = await req('sales-leads/stats', 200);
assert.ok(stats.body.total >= 3);
checks++;

console.log(`${checks} HTTP API checks passed.`);
