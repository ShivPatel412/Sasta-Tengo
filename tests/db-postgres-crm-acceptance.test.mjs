import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import { saveContactProfile, contactActivity } from '../lib/crm-contacts.mjs';
import { listLeads, moveLead, crmOverview } from '../lib/workspace-crm.mjs';
import {
  createSalesLead, getSalesLead, updateSalesLead, listSalesLeads, listKanbanLeads,
  salesPipelineStats, convertSalesLead, getSalesLeadSources, getSalesLeadActivity,
  searchSalesContacts, searchConvertibleSubmissions, moveSalesLead
} from '../lib/crm-sales-leads.mjs';
import {
  appointmentOverview, listAppointments, getAppointment, createAppointment,
  updateAppointment, rescheduleAppointment, cancelAppointment
} from '../lib/crm-appointments.mjs';
import { createCrmNote, updateCrmNote, getEntityTimeline } from '../lib/crm-notes.mjs';
import { reminderSummary, listReminders, createReminder, updateReminder } from '../lib/crm-reminders.mjs';
import { crmAnalytics } from '../lib/crm-analytics.mjs';
import { searchCrmRecords } from '../lib/crm-search.mjs';
import { exportCrmCsv, processCrmCsvImport } from '../lib/crm-csv.mjs';
import { crmNotificationStatus } from '../lib/crm-notifications.mjs';
import { listCrmWhatsappOverview } from '../lib/crm-whatsapp.mjs';

const RUN_LIVE = process.env.PG06B_CRM === '1';

test('PG-06B.05 Complete CRM & Appointments Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const created = {
    userId: null,
    contactIds: [],
    apptIds: [],
    leadIds: [],
    noteIds: [],
    reminderIds: []
  };

  try {
    const [owner] = await query(
      "INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id,name,email",
      [`CRM Owner ${suffix}`, `crm-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic-pass', 4)]
    );
    created.userId = owner.id;

    // 1. Contacts & Workspace CRM
    const cManual = await saveContactProfile(null, { name: `Manual ${suffix}`, email: `manual-${suffix}@example.invalid`, phone: '+91 98111 22333' });
    created.contactIds.push(cManual.id);
    // Duplicate email rejected cleanly (409)
    await assert.rejects(() => saveContactProfile(null, { name: 'Dup', email: `MANUAL-${suffix}@example.invalid`, phone: '' }), e => e.status === 409);

    const [cSub] = await query(
      "INSERT INTO contacts(name,email,phone,subject,message,is_read,is_manual,lead_status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,false,false,'new',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id",
      [`Sub ${suffix}`, `sub-${suffix}@example.invalid`, '+919822233444', `Subject ${suffix}`, 'Need help']
    );
    created.contactIds.push(cSub.id);

    const leadsList = await listLeads(new URL(`https://example.invalid/api/admin/forms?search=${suffix}&stage=new`));
    assert.equal(leadsList.count, 1);
    assert.equal(leadsList.data[0].id, cSub.id);
    await moveLead('contacts', cSub.id, { lead_status: 'qualified' });

    const overview = await crmOverview();
    assert.ok(overview.counts.contacts >= 2);
    assert.ok(overview.counts.submissions >= 1);

    // 2. Sales Leads & Submission Conversion
    const leadManual = await createSalesLead({ title: `Deal ${suffix}`, contact_id: cManual.id, category: 'Web', estimated_value: '2500.50', currency: 'USD' }, owner);
    created.leadIds.push(leadManual.id);
    const fetchedLead = await getSalesLead(leadManual.id);
    assert.equal(fetchedLead.title, `Deal ${suffix}`);
    assert.equal(fetchedLead.estimated_value, '2500.50');

    const updLead = await updateSalesLead(leadManual.id, { contact_id: cSub.id, stage: 'proposal_sent', version: 1 }, owner);
    assert.equal(updLead.version, 2);
    const mvLead = await moveSalesLead(leadManual.id, { stage: 'negotiation', version: 2 }, owner);
    assert.equal(mvLead.version, 3);
    await assert.rejects(() => moveSalesLead(leadManual.id, { stage: 'won', version: 2 }, owner), e => e.status === 409);

    // Convert submission -> lead + duplicate rejection (409) + manual contact rejection (422)
    const convLead = await convertSalesLead({ resource: 'contacts', record_id: cSub.id, title: `Converted ${suffix}`, stage: 'qualified', priority: 'high' }, owner);
    created.leadIds.push(convLead.id);
    await assert.rejects(() => convertSalesLead({ resource: 'contacts', record_id: cSub.id, title: 'Dup', stage: 'new', priority: 'low' }, owner), e => e.status === 409);
    await assert.rejects(() => convertSalesLead({ resource: 'contacts', record_id: cManual.id, title: 'Bad', stage: 'new', priority: 'low' }, owner), e => e.status === 422);

    const sources = await getSalesLeadSources(convLead.id);
    assert.equal(sources.length, 1);
    assert.equal(sources[0].record_id, cSub.id);
    assert.ok((await getSalesLeadActivity(leadManual.id)).length >= 3);
    assert.ok((await listSalesLeads(new URL(`https://example.invalid/?search=${suffix}`))).count >= 2);
    assert.ok((await listKanbanLeads(new URL(`https://example.invalid/?search=${suffix}`))).count >= 2);
    assert.ok((await salesPipelineStats()).total >= 2);
    assert.ok((await searchSalesContacts(new URL(`https://example.invalid/?search=${suffix}`))).data.length >= 2);
    assert.ok((await searchConvertibleSubmissions(new URL(`https://example.invalid/?search=${suffix}`))).data.some(r => r.converted_lead_id === convLead.id));

    // 3. Appointments CRUD + Overlap Detection + Events
    const slotBase = new Date(Date.now() + 5 * 86400 * 1000).toISOString();
    const appt = await createAppointment({
      client_name: `Appt Client ${suffix}`,
      client_email: `sub-${suffix}@example.invalid`,
      client_phone: '+91 98222 33444',
      contact_id: cSub.id,
      lead_id: leadManual.id,
      appointment_date: slotBase,
      duration_minutes: 60,
      meeting_type: 'video',
      notes: `Discovery ${suffix}`
    }, owner);
    created.apptIds.push(appt.id);

    // Overlapping slot rejected (409)
    const overlapIso = new Date(Date.parse(slotBase) + 30 * 60 * 1000).toISOString();
    await assert.rejects(() => createAppointment({
      client_name: 'Overlap', client_email: 'o@example.invalid', client_phone: '+919800000000',
      appointment_date: overlapIso, duration_minutes: 30
    }, owner), e => e.status === 409);

    const apptDetail = await getAppointment(appt.id);
    assert.equal(apptDetail.client_name, `Appt Client ${suffix}`);
    assert.ok((await listAppointments(new URL(`https://example.invalid/?scope=upcoming&search=${suffix}`))).count === 1);
    assert.ok((await appointmentOverview(new URL('https://example.invalid/?tz=Asia/Kolkata'))).upcoming >= 1);

    const updAppt = await updateAppointment(appt.id, { notes: `Updated ${suffix}`, version: 1 }, owner);
    assert.equal(updAppt.version, 2);
    const resched = await rescheduleAppointment(appt.id, { appointment_date: new Date(Date.parse(slotBase) + 24 * 3600 * 1000).toISOString(), version: 2, reason: 'Client requested' }, owner);
    assert.equal(resched.version, 3);
    const cancelled = await cancelAppointment(appt.id, { version: 3, reason: 'Done' }, owner);
    assert.equal(cancelled.status, 'cancelled');

    // Contact activity cross-references
    const act = await contactActivity(cSub.id);
    assert.equal(act.originalSubmission, true);
    assert.ok(act.appointments.some(a => a.id === appt.id));

    // 4. Notes & Unified Contact/Lead Timeline (including jsonb ->> 'contact_id' lookup!)
    const note = await createCrmNote({ entity_type: 'lead', entity_id: leadManual.id, body: `Note 1 ${suffix}` }, owner);
    created.noteIds.push(note.id);
    const noteUpd = await updateCrmNote(note.id, { body: `Note edited ${suffix}`, version: 1 }, owner);
    assert.equal(noteUpd.version, 2);
    const leadTimeline = await getEntityTimeline(new URL(`https://example.invalid/?entity_type=lead&entity_id=${leadManual.id}`));
    assert.ok(leadTimeline.counts.notes === 1 && leadTimeline.counts.system >= 3);
    const contactTimeline = await getEntityTimeline(new URL(`https://example.invalid/?entity_type=contact&entity_id=${cManual.id}`));
    assert.ok(contactTimeline.items.some(i => i.event_type === 'contact_changed'), 'PostgreSQL jsonb ->> lookup must match contact_changed events');

    // 5. Reminders
    const rem = await createReminder({
      entity_type: 'lead',
      entity_id: leadManual.id,
      title: `Followup ${suffix}`,
      priority: 'high',
      due_at: new Date(Date.now() - 3600 * 1000).toISOString()
    }, owner);
    created.reminderIds.push(rem.id);
    const sum = await reminderSummary(owner.id);
    assert.equal(sum.overdue, 1);
    const rems = await listReminders(new URL(`https://example.invalid/?status=overdue&search=${suffix}`), owner.id);
    assert.equal(rems.data.length, 1);
    assert.equal(rems.data[0].overdue, true);
    const remDone = await updateReminder(rem.id, { status: 'completed', version: 1 }, owner);
    assert.equal(remDone.status, 'completed');

    // 6. Search, Analytics, CSV, Notifications, WhatsApp Overview
    const todayIso = new Date().toISOString().slice(0, 10);
    const searchRes = await searchCrmRecords(new URL(`https://example.invalid/?scope=all&search=${suffix}&sortBy=close_date`));
    assert.ok(searchRes.count >= 4);

    const analytics = await crmAnalytics(new URL(`https://example.invalid/?from=${todayIso}&to=${todayIso}`));
    assert.ok(analytics.leads.total >= 2);
    assert.ok(analytics.conversion.converted_submissions >= 1);

    const csvOut = await exportCrmCsv('contacts', new URL('https://example.invalid/'));
    assert.match(csvOut.csv, new RegExp(suffix));

    const importRes = await processCrmCsvImport({
      entity: 'contacts',
      csvText: `name,email,phone\nCSV ${suffix},csv-${suffix}@example.invalid,+919844455666`,
      mode: 'commit',
      confirmImport: true
    }, owner);
    assert.equal(importRes.importedCount, 1);
    created.contactIds.push(...importRes.insertedIds);

    const notif = await crmNotificationStatus();
    assert.equal(notif.policyAvailable, true);
    assert.equal(notif.outboxAvailable, true);

    const wa = await listCrmWhatsappOverview(new URL(`https://example.invalid/?search=${suffix}`));
    assert.equal(wa.inboundAvailable || wa.inbound_available, true);
    assert.equal(wa.conversations_available, true);
  } finally {
    try {
      if (created.reminderIds.length) await query('DELETE FROM next_crm_reminders WHERE id = ANY($1)', [created.reminderIds]);
      if (created.noteIds.length) await query('DELETE FROM next_crm_notes WHERE id = ANY($1)', [created.noteIds]);
      if (created.apptIds.length) {
        await query('DELETE FROM next_crm_appointment_events WHERE appointment_id = ANY($1)', [created.apptIds]);
        await query('DELETE FROM appointments WHERE id = ANY($1)', [created.apptIds]);
      }
      if (created.leadIds.length) {
        await query('DELETE FROM next_crm_activity WHERE lead_id = ANY($1)', [created.leadIds]);
        await query('DELETE FROM next_crm_lead_sources WHERE lead_id = ANY($1)', [created.leadIds]);
        await query('DELETE FROM next_crm_leads WHERE id = ANY($1)', [created.leadIds]);
      }
      if (created.contactIds.length) await query('DELETE FROM contacts WHERE id = ANY($1)', [created.contactIds]);
      if (created.userId) await query('DELETE FROM users WHERE id=$1', [created.userId]);
      await query('DELETE FROM next_booking_mutex WHERE id=2');
      for (const table of ['contacts', 'appointments', 'next_crm_leads', 'next_crm_lead_sources', 'next_crm_activity', 'next_crm_appointment_events', 'next_crm_notes', 'next_crm_reminders', 'users']) {
        const [r] = await query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(r.n, 0, `Synthetic cleanup incomplete for ${table}`);
      }
    } finally {
      await closePostgresDatabase();
    }
  }
});
