import assert from 'node:assert/strict';

const writeBase = process.env.APPT_WRITE_URL || 'http://md02-06-write:3000';
const readBase = process.env.APPT_READ_URL || 'http://md02-06-review:3000';
const sessionCookie = process.env.APPT_SESSION_COOKIE;
const origin = process.env.APPT_ORIGIN || 'https://localhost:3443';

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

// 1. Auth, origin & read-only enforcement
await req('crm-appointments', 401, { auth: false });
await req('crm-appointments/overview', 401, { auth: false });
await req('crm-appointments', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: {} });
await req('crm-appointments', 503, { mode: 'review', method: 'POST', data: {} });

// 2. Lookup seeded contact & lead
const contacts = await req('sales-leads/contacts', 200);
const contactId = contacts.body.data[0].id;
const leads = await req('sales-leads', 200);
const leadId = leads.body.data[0].id;
checks += 2;

// 3. Create appointment in Asia/Kolkata (+05:30)
const created = await req('crm-appointments', 201, {
  method: 'POST',
  data: {
    client_name: 'Appt Client',
    client_email: 'appt@md02.invalid',
    client_phone: '+919999000444',
    contact_id: contactId,
    lead_id: leadId,
    appointment_date: '2027-06-10T15:30:00+05:30',
    duration_minutes: 30,
    meeting_type: 'video',
    meeting_location: 'Google Meet',
    meeting_url: 'https://meet.example.invalid/abc',
    notes: 'Discuss architecture',
    admin_notes: 'Private internal prep note'
  }
});
assert.equal(created.body.appointment_date, '2027-06-10 10:00:00');
checks++;

// 4. Conflict detection (exact & overlapping slot rejected with 409)
await req('crm-appointments', 409, {
  method: 'POST',
  data: {
    client_name: 'Overlap Client',
    client_email: 'overlap@md02.invalid',
    client_phone: '+919999000555',
    appointment_date: '2027-06-10T10:15:00Z',
    duration_minutes: 30
  }
});

// Adjacent slot (10:30Z) allowed
const adjacent = await req('crm-appointments', 201, {
  method: 'POST',
  data: {
    client_name: 'Adjacent Client',
    client_email: 'adj@md02.invalid',
    client_phone: '+919999000666',
    appointment_date: '2027-06-10T10:30:00Z',
    duration_minutes: 30
  }
});
assert.ok(adjacent.body.id);
checks++;

// 5. Partial edit preserves fields and increments version
const updated = await req(`crm-appointments/${created.body.id}`, 200, {
  method: 'PUT',
  data: { meeting_location: 'Updated Meet Room', version: 1 }
});
assert.equal(updated.body.version, 2);
const detail = await req(`crm-appointments/${created.body.id}`, 200);
assert.equal(detail.body.contact_id, contactId);
assert.equal(detail.body.lead_id, leadId);
assert.equal(detail.body.admin_notes, 'Private internal prep note');
assert.equal(detail.body.meeting_location, 'Updated Meet Room');
assert.match(detail.headers.get('cache-control') || '', /private.*no-store/);
checks += 5;

// 6. Reschedule & conflict check & history
await req(`crm-appointments/${created.body.id}/reschedule`, 409, {
  method: 'PATCH',
  data: { appointment_date: '2027-06-10T10:30:00Z', version: 2 }
});

const rescheduled = await req(`crm-appointments/${created.body.id}/reschedule`, 200, {
  method: 'PATCH',
  data: { appointment_date: '2027-06-11T12:00:00+05:30', reason: 'Client travel', version: 2 }
});
assert.equal(rescheduled.body.version, 3);
assert.equal(rescheduled.body.appointment_date, '2027-06-11 06:30:00');
checks += 2;

// 7. Cancel frees slot
const cancelled = await req(`crm-appointments/${created.body.id}/cancel`, 200, {
  method: 'PATCH',
  data: { reason: 'Postponed', version: 3 }
});
assert.equal(cancelled.body.status, 'cancelled');
assert.equal(cancelled.body.version, 4);
checks += 2;

const rebooked = await req('crm-appointments', 201, {
  method: 'POST',
  data: {
    client_name: 'Rebooked Slot',
    client_email: 'rebook@md02.invalid',
    client_phone: '+919999000777',
    appointment_date: '2027-06-11T06:30:00Z',
    duration_minutes: 30
  }
});
assert.ok(rebooked.body.id);
checks++;

const afterDetail = await req(`crm-appointments/${created.body.id}`, 200);
assert.ok(afterDetail.body.history.some(e => e.event_type === 'appointment_rescheduled'));
assert.ok(afterDetail.body.history.some(e => e.event_type === 'appointment_cancelled'));
checks += 2;

const overview = await req('crm-appointments/overview?tz=Asia/Kolkata', 200);
assert.equal(overview.body.timeZone, 'Asia/Kolkata');
assert.ok(overview.body.upcoming >= 2);
assert.ok(overview.body.cancelled >= 1);
checks += 3;

console.log(`${checks} appointment HTTP checks passed.`);
