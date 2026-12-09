import assert from 'node:assert/strict';

const writeBase = process.env.B2_WRITE_URL || 'http://md02-b2-write:3000';
const readBase = process.env.B2_READ_URL || 'http://md02-b2-review:3000';
const sessionCookie = process.env.B2_SESSION_COOKIE;
const origin = process.env.B2_ORIGIN || 'https://localhost:3443';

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
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

// 1. Auth, origin & read-only checks for crm-notes
await req('admin/crm-notes/timeline?entity_type=contact&entity_id=1', 401, { auth: false });
await req('admin/crm-notes', 401, { auth: false, method: 'POST', data: { entity_type: 'contact', entity_id: '1', body: 'x' } });
await req('admin/crm-notes', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { entity_type: 'contact', entity_id: '1', body: 'x' } });
await req('admin/crm-notes', 503, { mode: 'review', method: 'POST', data: { entity_type: 'contact', entity_id: '1', body: 'x' } });

// 2. Lookup seeded contact, lead, appointment
const contacts = await req('admin/sales-leads/contacts', 200);
const contactId = contacts.body.data[0].id;
const leads = await req('admin/sales-leads', 200);
const leadId = leads.body.data[0].id;
const appts = await req('admin/crm-appointments', 200);
const apptId = appts.body.data[0].id;
checks += 3;

// 3. Create & edit private notes on contact, lead, and appointment
for (const [entity_type, entity_id, text] of [
  ['contact', contactId, 'Contact private note'],
  ['lead', leadId, 'Lead private note'],
  ['appointment', apptId, 'Appointment private note']
]) {
  const created = await req('admin/crm-notes', 201, {
    method: 'POST',
    data: { entity_type, entity_id, body: text }
  });
  assert.equal(created.body.version, 1);
  assert.equal(created.body.author_name, 'Owner Fixture');
  checks += 2;

  await req(`admin/crm-notes/${created.body.id}`, 409, {
    method: 'PUT',
    data: { body: 'Stale edit', version: 99 }
  });

  const edited = await req(`admin/crm-notes/${created.body.id}`, 200, {
    method: 'PUT',
    data: { body: `${text} (updated)`, version: 1 }
  });
  assert.equal(edited.body.version, 2);
  checks++;
}

// 4. Verify timeline combines editable notes + immutable system events and filters work
const leadTimeline = await req(`admin/crm-notes/timeline?entity_type=lead&entity_id=${leadId}&filter=all`, 200);
assert.ok(leadTimeline.body.items.some(i => i.kind === 'note' && i.editable === true && i.edited === true));
assert.ok(leadTimeline.body.items.some(i => i.kind === 'system' && i.editable === false && i.event_type === 'lead_created'));
assert.match(leadTimeline.headers.get('cache-control') || '', /private.*no-store/);
checks += 3;

const apptTimeline = await req(`admin/crm-notes/timeline?entity_type=appointment&entity_id=${apptId}&filter=reschedule`, 200);
assert.ok(apptTimeline.body.items.every(i => i.kind === 'system'));
checks++;

const contactTimeline = await req(`admin/crm-notes/timeline?entity_type=contact&entity_id=${contactId}&filter=all`, 200);
assert.ok(contactTimeline.body.items.some(i => i.kind === 'note'));
assert.ok(contactTimeline.body.items.some(i => i.kind === 'system'));
checks += 2;

// 5. Public website APIs never expose private notes
const publicServices = await req('v1/services', 200, { auth: false });
assert.equal(JSON.stringify(publicServices.body).includes('private note'), false);
checks++;

console.log(`${checks} MD-02-08 notes & timeline HTTP checks passed.`);
