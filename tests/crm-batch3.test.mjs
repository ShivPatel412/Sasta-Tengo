import test from 'node:test';
import assert from 'node:assert/strict';

import { createReminderSchema, updateReminderSchema, createReminder, updateReminder, listReminders } from '../lib/crm-reminders.mjs';
import { searchCrmRecords } from '../lib/crm-search.mjs';
import { syntheticNotificationPreview, runSyntheticDeliveryTest } from '../lib/crm-notifications.mjs';
import { applyCrmWhatsappControl } from '../lib/crm-whatsapp.mjs';
import { rateLimitBudget } from '../lib/rate-limit.mjs';

const leadId = '12345678-1234-4234-8234-123456789012';

test('Reminder schemas and creation validate entity existence and UTC due dates', async () => {
  assert.equal(createReminderSchema.safeParse({
    entity_type: 'lead',
    entity_id: leadId,
    title: 'Follow up',
    due_at: '2027-01-10T10:00:00+05:30'
  }).success, true);

  assert.equal(updateReminderSchema.safeParse({ status: 'completed', version: 0 }).success, false);

  await assert.rejects(
    createReminder({ entity_type: 'lead', entity_id: leadId, title: 'X', due_at: '2027-01-10T10:00:00Z' }, { id: 1 }, { run: async () => [], atomic: w => w({}) }),
    /Lead not found/
  );
});

test('Reminder listing flags overdue items accurately', async () => {
  const run = async sql => sql.includes('COUNT(*)') ? [{ total: 2 }] : [
    { id: 1, owner_id: 1, entity_type: 'lead', entity_id: leadId, title: 'Past', status: 'pending', due_at: '2020-01-01 00:00:00', version: 1 },
    { id: 2, owner_id: 1, entity_type: 'lead', entity_id: leadId, title: 'Done', status: 'completed', due_at: '2020-01-01 00:00:00', version: 2 }
  ];
  const res = await listReminders(new URL('http://localhost/?status=all'), 1, run);
  assert.equal(res.data[0].overdue, true);
  assert.equal(res.data[1].overdue, false);
});

test('Reminder update checks optimistic version', async () => {
  const run = async () => [{ id: 1, owner_id: 1, status: 'pending', due_at: '2027-01-01 00:00:00', title: 'T', notes: null, priority: 'normal', version: 2 }];
  await assert.rejects(
    updateReminder('1', { status: 'completed', version: 1 }, { id: 1 }, { run, atomic: w => w({}) }),
    /Reminder changed/
  );
});

test('Advanced CRM search rejects invalid sort fields and parameterizes search', async () => {
  await assert.rejects(
    searchCrmRecords(new URL('http://localhost/?sortBy=password'), assert.fail),
    /Invalid sort field/
  );
  const calls = [];
  const run = async (sql, values) => {
    calls.push({ sql, values });
    return sql.includes('COUNT(*)') ? [{ total: 0 }] : [];
  };
  await searchCrmRecords(new URL("http://localhost/?scope=leads&search=x'OR%201=1&sortBy=value&sortDir=asc"), run);
  assert.ok(calls.every(c => !c.sql.includes("x'OR 1=1") && c.values.includes("x'OR 1=1")));
});

test('Synthetic CRM notification preview and delivery stay safe when mail delivery is disabled', async () => {
  const preview = syntheticNotificationPreview('contact');
  assert.equal(preview.sent, false);
  assert.equal(preview.dry_run, true);
  const delivered = await runSyntheticDeliveryTest({ env: { MAIL_DELIVERY_ENABLED: '0' }, run: async () => [] });
  assert.equal(delivered.delivered, 0);
  assert.equal(delivered.real_delivery_enabled, false);
});

test('WhatsApp CRM controls preserve irreversible opt-out state', async () => {
  const runOptedOut = async () => [{ status: 'opted_out' }];
  await assert.rejects(
    applyCrmWhatsappControl({ kind: 'inbound', sender: '919999000111', status: 'contacted' }, { run: runOptedOut }),
    /Opted-out WhatsApp leads/
  );
});

test('Batch 3 rate limits are registered', () => {
  assert.equal(rateLimitBudget('crm-reminders-read'), 120);
  assert.equal(rateLimitBudget('crm-reminders-write'), 30);
  assert.equal(rateLimitBudget('crm-search'), 120);
});
