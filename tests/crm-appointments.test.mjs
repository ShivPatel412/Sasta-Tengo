import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAppointmentSchema,
  updateAppointmentSchema,
  rescheduleAppointmentSchema,
  cancelAppointmentSchema,
  toUtcMysqlDatetime,
  resolveTimeZone,
  listAppointments,
  createAppointment,
  updateAppointment,
  rescheduleAppointment,
  cancelAppointment
} from '../lib/crm-appointments.mjs';
import { rateLimitBudget } from '../lib/rate-limit.mjs';

const leadId = '12345678-1234-4234-8234-123456789012';

test('Appointment timezone resolution and UTC conversion work accurately', () => {
  assert.equal(resolveTimeZone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.throws(() => resolveTimeZone('Mars/Olympus'), /Invalid time zone/);
  assert.equal(toUtcMysqlDatetime('2027-02-15T10:30:00+05:30'), '2027-02-15 05:00:00');
});

test('Appointment schemas reject unsafe URLs and invalid payloads', () => {
  assert.equal(createAppointmentSchema.safeParse({
    client_name: 'Asha',
    client_email: 'asha@example.invalid',
    client_phone: '+919999000111',
    appointment_date: '2027-02-15T10:30:00+05:30',
    meeting_url: 'javascript:alert(1)'
  }).success, false);

  assert.equal(createAppointmentSchema.safeParse({
    client_name: 'Asha',
    client_email: 'asha@example.invalid',
    client_phone: '+919999000111',
    appointment_date: '2027-02-15T10:30:00+05:30',
    meeting_type: 'video',
    meeting_url: 'https://meet.example.invalid/room'
  }).success, true);

  assert.equal(updateAppointmentSchema.safeParse({ client_name: 'Only name' }).success, false);
  assert.equal(rescheduleAppointmentSchema.safeParse({ appointment_date: '2027-02-16T10:00:00Z', version: 1 }).success, true);
  assert.equal(cancelAppointmentSchema.safeParse({ version: 1, reason: 'Client requested' }).success, true);
});

test('Appointment listing uses parameterized search and filters', async () => {
  const calls = [];
  const run = async (sql, values) => {
    calls.push({ sql, values });
    return sql.includes('COUNT(*)') ? [{ total: 0 }] : [];
  };
  const url = new URL('http://localhost/?scope=upcoming&status=confirmed&search=evil%27%20OR%201=1');
  const res = await listAppointments(url, run);
  assert.equal(res.count, 0);
  for (const call of calls) {
    assert.equal(call.sql.includes("evil' OR 1=1"), false);
    assert.ok(call.values.includes("evil' OR 1=1"));
  }
});

test('Reschedule rejects stale versions and completed appointments', async () => {
  const runStale = async () => [{ id: 1, status: 'confirmed', version: 3, appointment_date: '2027-02-15 05:00:00', duration_minutes: 30 }];
  await assert.rejects(
    rescheduleAppointment('1', { appointment_date: '2027-02-16T10:00:00Z', version: 2 }, { id: 1 }, { run: runStale, atomic: w => w({}) }),
    /Appointment changed/
  );

  const runCompleted = async () => [{ id: 1, status: 'completed', version: 2, appointment_date: '2027-02-15 05:00:00', duration_minutes: 30 }];
  await assert.rejects(
    rescheduleAppointment('1', { appointment_date: '2027-02-16T10:00:00Z', version: 2 }, { id: 1 }, { run: runCompleted, atomic: w => w({}) }),
    /Completed appointments/
  );
});

test('Partial appointment update preserves omitted fields and records events', async () => {
  const queries = [];
  const run = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes('SELECT * FROM appointments')) {
      return [{
        id: '7',
        service_id: null,
        contact_id: '4',
        lead_id: leadId,
        client_name: 'Client One',
        client_email: 'one@example.invalid',
        client_phone: '+919999000111',
        appointment_date: '2027-02-15 05:00:00',
        duration_minutes: 45,
        meeting_type: 'video',
        meeting_location: 'Google Meet',
        meeting_url: 'https://meet.example.invalid/one',
        status: 'confirmed',
        lead_status: 'qualified',
        notes: 'Agenda',
        admin_notes: 'Private note',
        version: 1
      }];
    }
    if (sql.includes('SELECT id FROM contacts') || sql.includes('SELECT id FROM next_crm_leads')) return [{ id: 1 }];
    if (sql.includes('UPDATE appointments')) return { affectedRows: 1 };
    return [];
  };

  const mockConn = {
    execute: async sql => sql.includes('next_booking_mutex') ? [[{ id: 1 }]] : [[]]
  };

  // Update without appointment_date or status -> should not clear them or fail
  const res = await updateAppointment(
    '7',
    { meeting_location: 'Zoom', version: 1 },
    { id: 1 },
    { run, atomic: w => w(mockConn) }
  );
  assert.equal(res.version, 2);
  const updateCall = queries.find(q => q.sql.includes('UPDATE appointments'));
  assert.equal(updateCall.values[1], '4');
  assert.equal(updateCall.values[2], leadId);
  assert.equal(updateCall.values[6], '2027-02-15 05:00:00');
  assert.equal(updateCall.values[9], 'Zoom');
  assert.equal(updateCall.values[12], 'confirmed');
  assert.equal(updateCall.values[14], 'Private note');
  assert.ok(queries.some(q => q.sql.includes('INSERT INTO next_crm_appointment_events') && q.values.includes('appointment_updated')));
});

test('Appointment creation validates contact and lead existence and never enqueues mail', async () => {
  const queries = [];
  const run = async (sql) => {
    queries.push(sql);
    if (sql.includes('FROM contacts')) return [];
    return [];
  };
  await assert.rejects(
    createAppointment({
      client_name: 'A',
      client_email: 'a@example.invalid',
      client_phone: '+919999000111',
      contact_id: '999',
      appointment_date: '2027-02-15T10:00:00Z'
    }, { id: 1 }, { run, atomic: w => w({}) }),
    /Contact not found/
  );
  assert.equal(queries.some(s => s.includes('next_mail_outbox')), false);
});

test('Cancel appointment is idempotent when already cancelled', async () => {
  const run = async () => [{ id: '1', status: 'cancelled', version: 3, appointment_date: '2027-02-15 05:00:00' }];
  const res = await cancelAppointment('1', { version: 3 }, { id: 1 }, { run, atomic: w => w({}) });
  assert.equal(res.unchanged, true);
  assert.equal(res.status, 'cancelled');
});

test('Appointment rate limits are configured', () => {
  assert.equal(rateLimitBudget('crm-appointments-read'), 120);
  assert.equal(rateLimitBudget('crm-appointments-write'), 30);
});
