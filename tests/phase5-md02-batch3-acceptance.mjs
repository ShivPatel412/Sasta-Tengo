import assert from 'node:assert/strict';

const writeBase = process.env.B3_WRITE_URL || 'http://md02-b3-write:3000';
const readBase = process.env.B3_READ_URL || 'http://md02-b3-review:3000';
const sessionCookie = process.env.B3_SESSION_COOKIE;
const origin = process.env.B3_ORIGIN || 'https://localhost:3443';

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
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

// 1. Auth, origin & read-only checks
for (const p of ['crm-reminders', 'crm-reminders/summary', 'crm-search', 'crm-notifications', 'crm-whatsapp']) {
  await req(p, 401, { auth: false });
}
await req('crm-reminders', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: {} });
await req('crm-reminders', 503, { mode: 'review', method: 'POST', data: {} });
await req('crm-whatsapp', 503, { mode: 'review', method: 'PATCH', data: {} });

// 2. Reminders create, overdue detection, complete, stale version check
const leads = await req('sales-leads', 200);
const leadId = leads.body.data[0].id;
const overdueReminder = await req('crm-reminders', 201, {
  method: 'POST',
  data: {
    entity_type: 'lead',
    entity_id: leadId,
    title: 'Overdue follow-up',
    priority: 'high',
    due_at: '2025-01-01T10:00:00Z'
  }
});
assert.equal(overdueReminder.body.version, 1);
checks += 2;

const summary = await req('crm-reminders/summary', 200);
assert.ok(summary.body.overdue >= 1);
assert.ok(summary.body.pending >= 1);
checks += 2;

const listed = await req('crm-reminders?status=overdue', 200);
assert.ok(listed.body.data.some(r => r.id === overdueReminder.body.id && r.overdue === true));
checks++;

await req(`crm-reminders/${overdueReminder.body.id}`, 409, {
  method: 'PATCH',
  data: { status: 'completed', version: 99 }
});
const completed = await req(`crm-reminders/${overdueReminder.body.id}`, 200, {
  method: 'PATCH',
  data: { status: 'completed', version: 1 }
});
assert.equal(completed.body.status, 'completed');
checks++;

// 3. Advanced search across entities and sorting
const searchLeads = await req('crm-search?scope=leads&sortBy=value&sortDir=desc', 200);
assert.ok(searchLeads.body.data.length >= 1);
const searchContacts = await req('crm-search?scope=contacts&search=Seeded', 200);
assert.ok(searchContacts.body.data.length >= 1);
await req('crm-search?sortBy=bad', 422);
checks += 2;

// 4. Notifications status & synthetic preview (real mail disabled)
const notifStatus = await req('crm-notifications', 200);
assert.equal(notifStatus.body.delivery_enabled, false);
const preview = await req('crm-notifications', 200, { method: 'POST', data: { action: 'preview', kind: 'contact' } });
assert.equal(preview.body.sent, false);
assert.equal(preview.body.dry_run, true);
checks += 3;

// 5. WhatsApp CRM controls (human takeover & irreversible opt-out)
const waBefore = await req('crm-whatsapp', 200);
assert.equal(waBefore.body.outbound_messaging_disabled, true);
assert.ok(waBefore.body.inbound.length >= 1);
assert.ok(waBefore.body.conversations.length >= 1);
checks += 3;

await req('crm-whatsapp', 200, {
  method: 'PATCH',
  data: { kind: 'inbound', sender: '919999000111', status: 'opted_out' }
});
await req('crm-whatsapp', 409, {
  method: 'PATCH',
  data: { kind: 'inbound', sender: '919999000111', status: 'contacted' }
});

const conv = waBefore.body.conversations[0];
await req('crm-whatsapp', 200, {
  method: 'PATCH',
  data: { kind: 'conversation', id: conv.id, version: Number(conv.version), state: 'human_takeover' }
});

console.log(`${checks} Batch 3 HTTP checks passed.`);
