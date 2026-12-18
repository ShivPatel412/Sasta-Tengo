import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import { query, transaction, closePostgresDatabase } from '../lib/db.mjs';
import { GET } from '../app/api/v1/[...path]/route.js';
import { POST } from '../lib/public-api.mjs';
import { deliver, enqueue } from '../lib/mail.mjs';
import {
  approveNotificationRetry,
  defaultPolicy,
  loadNotificationPolicy,
  notificationHistory,
  queueSystemNotification,
  saveNotificationPolicy
} from '../lib/notification-settings.mjs';
import {
  dispatchLeads,
  getConversation,
  updateConversation
} from '../lib/lead-conversations.mjs';
import { claimProxyNonce } from '../lib/proxy-replay.mjs';
import { publicReadStatement } from '../lib/public-read-sql.mjs';
import { publicWriteStatement } from '../lib/public-write-sql.mjs';

const RUN_LIVE = process.env.PG06B_PUBLIC_QUEUE === '1';

function restoreEnv(snapshot) {
  for (const [k, v] of Object.entries(snapshot)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

test('PG-06B.04D Public API, Replay, Mail Outbox, and WhatsApp Lead Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');
  assert.equal(process.env.PGDATABASE, 'sasta_tengo');
  assert.equal(process.env.PGUSER, 'sasta_pg_runtime');

  const envSnapshot = {
    MIGRATION_READ_ONLY: process.env.MIGRATION_READ_ONLY,
    RATE_LIMIT_SECRET: process.env.RATE_LIMIT_SECRET,
    TRUSTED_PROXY_REQUIRED: process.env.TRUSTED_PROXY_REQUIRED,
    TRUST_CF_CONNECTING_IP: process.env.TRUST_CF_CONNECTING_IP,
    NEXT_PUBLIC_LEADS_ENABLED: process.env.NEXT_PUBLIC_LEADS_ENABLED,
    MAIL_DELIVERY_ENABLED: process.env.MAIL_DELIVERY_ENABLED,
    PG_QUEUE_TEST_ONLY: process.env.PG_QUEUE_TEST_ONLY,
    PG_PUBLIC_FORM_TEST_ONLY: process.env.PG_PUBLIC_FORM_TEST_ONLY,
    SMTP_FROM: process.env.SMTP_FROM,
    LEAD_RECIPIENT: process.env.LEAD_RECIPIENT,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,
    APP_ORIGIN: process.env.APP_ORIGIN,
    LEADS_N8N_WEBHOOK_URL: process.env.LEADS_N8N_WEBHOOK_URL,
    LEADS_N8N_WEBHOOK_KEY: process.env.LEADS_N8N_WEBHOOK_KEY
  };

  const suffix = randomBytes(8).toString('hex');
  const createdIds = {
    services: [],
    projects: [],
    experience: [],
    education: [],
    contacts: [],
    appointments: [],
    outbox: [],
    sysNotices: [],
    rateBuckets: [],
    prefExisted: false,
    oldPolicy: null
  };

  const rateIps = ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4', '198.51.100.5'];
  const startWindow = Math.floor(Date.now() / 600000);
  const [prefBefore] = await query('SELECT policy FROM next_notification_preferences WHERE id=1');
  if (prefBefore) {
    createdIds.prefExisted = true;
    createdIds.oldPolicy = prefBefore.policy;
  }

  try {
    process.env.RATE_LIMIT_SECRET = randomBytes(32).toString('hex');
    process.env.TRUSTED_PROXY_REQUIRED = '0';
    process.env.TRUST_CF_CONNECTING_IP = '1';
    process.env.MIGRATION_READ_ONLY = '0';
    process.env.NEXT_PUBLIC_LEADS_ENABLED = '1';
    process.env.MAIL_DELIVERY_ENABLED = '0';
    process.env.PG_QUEUE_TEST_ONLY = '1';
    process.env.PG_PUBLIC_FORM_TEST_ONLY = '1';
    process.env.APP_ORIGIN = 'https://example.invalid';

    // -----------------------------------------------------------------------
    // Task D02: SQL planning & replay protection against live schema
    // -----------------------------------------------------------------------
    await transaction(async conn => {
      await conn.query('SET TRANSACTION READ ONLY');
      for (const [res, filter, args] of [
        ['services', 'all', []],
        ['services', 'id', ['1']],
        ['projects', 'all', []],
        ['projects', 'featured', []],
        ['projects', 'category', ['Web']],
        ['projects', 'id', ['1']],
        ['experience', 'all', []],
        ['education', 'all', []]
      ]) {
        await query('EXPLAIN ' + publicReadStatement(res, filter, 'postgres'), args, conn);
      }
      for (const [name, args] of [
        ['contactDuplicate', ['a@example.invalid', 'sub', 'msg']],
        ['activeService', ['1']],
        ['bookingLock', []],
        ['bookingConflict', ['2030-01-01T12:00:00Z', '0']]
      ]) {
        await query('EXPLAIN ' + publicWriteStatement(name, 'postgres'), args, conn);
      }
    });

    const replayNonce = randomUUID();
    const replaySecret = randomBytes(32).toString('hex');
    await claimProxyNonce(replayNonce, replaySecret);
    await assert.rejects(() => claimProxyNonce(replayNonce, replaySecret), e => e.status === 409);
    const replayRows = await query(
      "DELETE FROM next_rate_limits WHERE expires_at >= CURRENT_TIMESTAMP - INTERVAL '1 hour' AND hits = 1 RETURNING bucket"
    );
    assert.ok(replayRows.length >= 1);

    // Verify prod schema table count is either uninitialized (0) or baseline (102)
    const [prodTables] = await query(
      "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'sasta'"
    );
    assert.ok(prodTables.n === 0 || prodTables.n === 102, `Unexpected sasta table count: ${prodTables.n}`);

    // -----------------------------------------------------------------------
    // Task D03: Public READ contracts against live sasta_pg05_val
    // -----------------------------------------------------------------------
    const [svcActive] = await query(
      "INSERT INTO services(title,description,price,duration,is_active,created_at,updated_at) VALUES($1,$2,99.50,45,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id",
      [`Svc Active ${suffix}`, 'Active service']
    );
    const [svcInactive] = await query(
      "INSERT INTO services(title,description,price,duration,is_active,created_at,updated_at) VALUES($1,$2,50.00,30,false,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id",
      [`Svc Inactive ${suffix}`, 'Inactive service']
    );
    createdIds.services.push(svcActive.id, svcInactive.id);

    const [projFeat] = await query(
      `INSERT INTO projects(title,description,poster,gallery,technologies,category,is_featured,"order",created_at,updated_at)
       VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,true,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`,
      [`Proj Featured ${suffix}`, 'Feat desc', 'projects/cover.png', JSON.stringify(['projects/g1.png', 'https://cdn.example.invalid/g2.png']), JSON.stringify(['Next.js', 'PostgreSQL']), `WebDesign-${suffix}`]
    );
    const [projReg] = await query(
      `INSERT INTO projects(title,description,poster,gallery,technologies,category,is_featured,"order",created_at,updated_at)
       VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,false,2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`,
      [`Proj Regular ${suffix}`, 'Reg desc', null, JSON.stringify([]), JSON.stringify(['Node.js']), `Mobile-${suffix}`]
    );
    createdIds.projects.push(projFeat.id, projReg.id);

    const [expRow] = await query(
      `INSERT INTO experience(title,company,start_date,end_date,is_current,description,highlights,technologies,"order",created_at,updated_at)
       VALUES($1,$2,'2025-01-01',NULL,true,'Built systems','["Led migration"]'::jsonb,'["Postgres"]'::jsonb,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`,
      [`Engineer ${suffix}`, `Co ${suffix}`]
    );
    createdIds.experience.push(expRow.id);

    const [eduRow] = await query(
      `INSERT INTO education(degree,institution,field_of_study,start_year,end_year,is_current,"order",created_at,updated_at)
       VALUES($1,$2,'CS',2020,2024,false,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`,
      [`BTech ${suffix}`, `Uni ${suffix}`]
    );
    createdIds.education.push(eduRow.id);

    const ctx = path => ({ params: Promise.resolve({ path }) });
    const getServices = await GET(new Request('https://example.invalid/api/v1/services'), ctx(['services']));
    assert.equal(getServices.status, 200);
    const svcs = await getServices.json();
    assert.ok(svcs.some(s => s.id === svcActive.id && s.is_active === true && s.price === '99.50'));
    assert.ok(!svcs.some(s => s.id === svcInactive.id));

    const getInactiveSvc = await GET(new Request(`https://example.invalid/api/v1/services/${svcInactive.id}`), ctx(['services', svcInactive.id]));
    assert.equal(getInactiveSvc.status, 404);

    const getFeatured = await GET(new Request('https://example.invalid/api/v1/projects/featured'), ctx(['projects', 'featured']));
    assert.equal(getFeatured.status, 200);
    const featured = await getFeatured.json();
    const featItem = featured.find(p => p.id === projFeat.id);
    assert.ok(featItem);
    assert.equal(featItem.is_featured, true);
    assert.equal(featItem.poster_url, '/storage/projects/cover.png');
    assert.deepEqual(featItem.gallery_urls, ['/storage/projects/g1.png', 'https://cdn.example.invalid/g2.png']);
    assert.deepEqual(featItem.technologies, ['Next.js', 'PostgreSQL']);

    const getCat = await GET(new Request(`https://example.invalid/api/v1/projects/category/webdesign-${suffix}`), ctx(['projects', 'category', `webdesign-${suffix}`]));
    assert.equal(getCat.status, 200);
    const catRows = await getCat.json();
    assert.equal(catRows.length, 1);
    assert.equal(catRows[0].id, projFeat.id);

    const getOverflow = await GET(new Request('https://example.invalid/api/v1/projects/9223372036854775808'), ctx(['projects', '9223372036854775808']));
    assert.equal(getOverflow.status, 404);

    const getExp = await GET(new Request('https://example.invalid/api/v1/experience'), ctx(['experience']));
    assert.equal(getExp.status, 200);
    const exps = await getExp.json();
    assert.ok(exps.some(e => e.id === expRow.id && e.is_current === true && e.start_date === '2025-01-01'));

    const getEdu = await GET(new Request('https://example.invalid/api/v1/education'), ctx(['education']));
    assert.equal(getEdu.status, 200);
    const edus = await getEdu.json();
    assert.ok(edus.some(e => e.id === eduRow.id && e.is_current === false));

    // -----------------------------------------------------------------------
    // Task D04: Contact submission, concurrent duplicate suppression & rollback
    // -----------------------------------------------------------------------
    const scheduledTasks = [];
    const schedule = fn => scheduledTasks.push(fn());
    const contactPayload = {
      name: `Contact ${suffix}`,
      email: `pg06b-${suffix}@example.invalid`,
      phone: '+91 98765 43210',
      subject: `Subject ${suffix}`,
      message: `Hello world ${suffix}`,
      whatsapp_consent: true
    };
    const makePost = (pathSeg, bodyObj, ip = '198.51.100.1') => new Request(`https://example.invalid/api/v1/${pathSeg}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify(bodyObj)
    });

    const dupResults = await Promise.all(
      Array.from({ length: 5 }, () => POST(makePost('contacts', contactPayload), ctx(['contacts']), schedule))
    );
    await Promise.all(scheduledTasks.splice(0));
    for (const r of dupResults) assert.equal(r.status, 201);

    const contactRows = await query('SELECT * FROM contacts WHERE email=$1', [contactPayload.email]);
    assert.equal(contactRows.length, 1, 'Concurrent duplicate contact submissions must create only 1 row');
    createdIds.contacts.push(contactRows[0].id);

    const contactOutbox = await query("SELECT * FROM next_mail_outbox WHERE kind='contact' AND record_id=$1", [contactRows[0].id]);
    assert.equal(contactOutbox.length, 1);
    createdIds.outbox.push(contactOutbox[0].id);

    const contactWa = await query("SELECT * FROM next_lead_conversations WHERE resource='contacts' AND record_id=$1", [contactRows[0].id]);
    assert.equal(contactWa.length, 1);
    assert.equal(contactWa[0].phone, '+919876543210');
    assert.equal(contactWa[0].consent_version, 'whatsapp-followup-v1');
    assert.equal(contactWa[0].state, 'queued');
    assert.ok(contactWa[0].consented_at);

    // Read-only enforcement & rollback check
    process.env.MIGRATION_READ_ONLY = '1';
    const roRes = await POST(makePost('contacts', { ...contactPayload, subject: `RO-${suffix}` }), ctx(['contacts']), schedule);
    assert.equal(roRes.status, 503);
    process.env.MIGRATION_READ_ONLY = '0';

    // Invalid consent mid-TX rollback: force NEXT_PUBLIC_LEADS_ENABLED='0' rejected before TX;
    // test TX rollback on enqueueLead validation by triggering DB constraint error or disabled leads
    process.env.NEXT_PUBLIC_LEADS_ENABLED = '0';
    const disabledLeadRes = await POST(makePost('contacts', { ...contactPayload, subject: `NoWA-${suffix}` }, '198.51.100.5'), ctx(['contacts']), schedule);
    assert.equal(disabledLeadRes.status, 503);
    process.env.NEXT_PUBLIC_LEADS_ENABLED = '1';
    assert.equal((await query('SELECT id FROM contacts WHERE subject=$1', [`NoWA-${suffix}`])).length, 0);

    // -----------------------------------------------------------------------
    // Task D05: Appointment booking mutex, concurrency & project-requests
    // -----------------------------------------------------------------------
    const slotIso = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
    const apptResults = await Promise.all(
      Array.from({ length: 5 }, (_, i) => POST(makePost('appointments', {
        service_id: svcActive.id,
        client_name: `Client ${i} ${suffix}`,
        client_email: `appt-${i}-${suffix}@example.invalid`,
        client_phone: '+91 98765 00001',
        appointment_date: slotIso,
        notes: `Slot test ${suffix}`,
        whatsapp_consent: true
      }, '198.51.100.2'), ctx(['appointments']), schedule))
    );
    await Promise.all(scheduledTasks.splice(0));
    const apptStatuses = apptResults.map(r => r.status).sort();
    assert.deepEqual(apptStatuses, [201, 422, 422, 422, 422], 'Booking mutex must allow only 1 booking per time slot');

    const apptRows = await query('SELECT * FROM appointments WHERE notes=$1', [`Slot test ${suffix}`]);
    assert.equal(apptRows.length, 1);
    createdIds.appointments.push(apptRows[0].id);

    const apptOutbox = await query("SELECT * FROM next_mail_outbox WHERE kind='request' AND record_id=$1", [apptRows[0].id]);
    assert.equal(apptOutbox.length, 1);
    createdIds.outbox.push(apptOutbox[0].id);

    // Inactive service booking rejection
    const inactAppt = await POST(makePost('appointments', {
      service_id: svcInactive.id,
      client_name: `Client Inact ${suffix}`,
      client_email: `inact-${suffix}@example.invalid`,
      client_phone: '+919876500002',
      appointment_date: new Date(Date.now() + 96 * 3600 * 1000).toISOString()
    }, '198.51.100.3'), ctx(['appointments']), schedule);
    assert.equal(inactAppt.status, 422);

    // Project request submission
    const reqRes = await POST(makePost('project-requests', {
      service: 'Full Stack App',
      projectType: 'SaaS',
      description: `Project request ${suffix}`,
      features: ['Dashboard', 'API'],
      budget: '$5k-$10k',
      timeline: '4 weeks',
      fullName: `Requester ${suffix}`,
      email: `req-${suffix}@example.invalid`,
      phone: '+919876500003',
      country: 'India',
      confirmed: true
    }, '198.51.100.4'), ctx(['project-requests']), schedule);
    await Promise.all(scheduledTasks.splice(0));
    assert.equal(reqRes.status, 201);

    const [projReqRow] = await query('SELECT * FROM appointments WHERE client_email=$1', [`req-${suffix}@example.invalid`]);
    assert.ok(projReqRow);
    createdIds.appointments.push(projReqRow.id);
    assert.equal(projReqRow.request_data.projectType, 'SaaS');
    assert.deepEqual(projReqRow.request_data.features, ['Dashboard', 'API']);

    const [projReqOutbox] = await query("SELECT * FROM next_mail_outbox WHERE kind='request' AND record_id=$1", [projReqRow.id]);
    assert.ok(projReqOutbox);
    createdIds.outbox.push(projReqOutbox.id);

    // -----------------------------------------------------------------------
    // Task D06: Mail outbox claims, mock SMTP delivery, failure hold & retry, system notifications
    // -----------------------------------------------------------------------
    const savedPolicy = await saveNotificationPolicy({ ...defaultPolicy, rsvp: { admin: true, client: false } });
    assert.deepEqual(await loadNotificationPolicy(), savedPolicy);

    const noticeCorr = randomUUID();
    await Promise.all([
      queueSystemNotification({ code: 'AUTOMATION_FAILURE', correlation_id: noticeCorr }),
      queueSystemNotification({ code: 'AUTOMATION_FAILURE', correlation_id: noticeCorr })
    ]);
    const sysRows = await query('SELECT id FROM next_system_notifications WHERE correlation_id=$1', [noticeCorr]);
    assert.equal(sysRows.length, 1);
    createdIds.sysNotices.push(sysRows[0].id);

    const sysOutbox = await query("SELECT id FROM next_mail_outbox WHERE kind='system' AND record_id=$1", [sysRows[0].id]);
    assert.equal(sysOutbox.length, 1);
    createdIds.outbox.push(sysOutbox[0].id);

    // Mock SMTP config (synthetic *.example.invalid only)
    const mailEnv = {
      ...process.env,
      MAIL_DELIVERY_ENABLED: '1',
      PG_QUEUE_TEST_ONLY: '1',
      SMTP_FROM: 'Owner <owner@example.invalid>',
      LEAD_RECIPIENT: 'admin@example.invalid',
      SMTP_HOST: 'smtp.example.invalid',
      SMTP_PORT: '587',
      SMTP_USER: 'fixture',
      SMTP_PASSWORD: 'synthetic-password',
      APP_ORIGIN: 'https://example.invalid'
    };
    const sentMessages = [];
    let forceFail = false;
    const mockCreateTransport = () => ({
      sendMail: async msg => {
        if (forceFail) throw new Error('Synthetic SMTP outage');
        sentMessages.push(msg);
        return { accepted: [msg.to] };
      },
      close() {}
    });

    // Disabled delivery touches nothing
    assert.equal(await deliver({ env: { ...mailEnv, MAIL_DELIVERY_ENABLED: '0' }, createTransport: mockCreateTransport }), 0);

    // Concurrent deliver workers claim pending jobs without duplicate sends
    const deliveryCounts = await Promise.all([
      deliver({ env: mailEnv, createTransport: mockCreateTransport }),
      deliver({ env: mailEnv, createTransport: mockCreateTransport })
    ]);
    assert.equal(deliveryCounts[0] + deliveryCounts[1], 4); // contact + appt + req + system
    const sentIds = sentMessages.map(m => m.messageId);
    assert.equal(new Set(sentIds).size, sentIds.length, 'Every delivered messageId must be unique');

    // Failed SMTP -> review_required hold -> manual retry approval -> recovery
    const failCorr = randomUUID();
    await queueSystemNotification({ code: 'RESOURCE_PRESSURE', correlation_id: failCorr });
    const [failNotice] = await query('SELECT id FROM next_system_notifications WHERE correlation_id=$1', [failCorr]);
    createdIds.sysNotices.push(failNotice.id);
    const [failOutbox] = await query("SELECT id FROM next_mail_outbox WHERE kind='system' AND record_id=$1", [failNotice.id]);
    createdIds.outbox.push(failOutbox.id);

    forceFail = true;
    assert.equal(await deliver({ env: mailEnv, createTransport: mockCreateTransport }), 0);
    const [heldState] = await query('SELECT status, error_code FROM next_mail_delivery_state WHERE outbox_id=$1', [failOutbox.id]);
    assert.equal(heldState.status, 'review_required');
    assert.equal(heldState.error_code, 'DELIVERY_UNCERTAIN');

    forceFail = false;
    // Still held without manual approval
    assert.equal(await deliver({ env: mailEnv, createTransport: mockCreateTransport }), 0);

    const retryRes = await approveNotificationRetry({ id: String(failOutbox.id), delivery_reviewed: true });
    assert.equal(retryRes.status, 'retry_approved');
    assert.equal(retryRes.delay_seconds, 60);

    // Advance clock lock strictly for synthetic row
    await query("UPDATE next_mail_outbox SET locked_until=CURRENT_TIMESTAMP - INTERVAL '1 second' WHERE id=$1", [failOutbox.id]);
    assert.equal(await deliver({ env: mailEnv, createTransport: mockCreateTransport }), 1);
    const [recovered] = await query('SELECT attempts, sent_at FROM next_mail_outbox WHERE id=$1', [failOutbox.id]);
    assert.equal(Number(recovered.attempts), 2);
    assert.ok(recovered.sent_at);

    // Terminal protection on sent job
    await assert.rejects(() => approveNotificationRetry({ id: String(failOutbox.id), delivery_reviewed: true }), e => e.status === 409);

    const history = await notificationHistory(new URLSearchParams('page=1'));
    assert.ok(history.data.length >= 5);
    assert.ok(history.data.some(h => h.id === failOutbox.id && h.status === 'sent'));

    // -----------------------------------------------------------------------
    // Task D07: WhatsApp lead dispatch & conversation state transitions
    // -----------------------------------------------------------------------
    const waEnv = {
      ...process.env,
      PG_QUEUE_TEST_ONLY: '1',
      LEADS_N8N_WEBHOOK_URL: 'https://n8n.shivpatel.in/webhook/synthetic-test',
      LEADS_N8N_WEBHOOK_KEY: 'k'.repeat(32)
    };
    const [apptWa] = await query("SELECT * FROM next_lead_conversations WHERE resource='appointments' AND record_id=$1", [apptRows[0].id]);
    assert.ok(apptWa);

    // Dispatch contact -> accepted (200), appointment -> uncertain (timeout throw)
    const dispatchRes = await dispatchLeads({
      env: waEnv,
      send: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        if (body.conversation_id === contactWa[0].id) return new Response('{}', { status: 200 });
        throw new Error('Synthetic timeout');
      }
    });
    assert.equal(dispatchRes.dispatched, 1);
    assert.equal(dispatchRes.waiting_configuration, false);

    const convRead = await getConversation(contactWa[0].id);
    assert.equal(convRead.state, 'accepted');
    assert.equal(convRead.can_message, true);
    assert.equal(convRead.lead.name, contactPayload.name);

    const apptConvRead = await getConversation(apptWa.id);
    assert.equal(apptConvRead.state, 'uncertain');
    assert.equal(apptConvRead.can_message, false);

    // State update + optimistic lock + appointment_requested + takeover -> opted_out
    const nextFuture = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const u1 = await updateConversation(contactWa[0].id, {
      version: convRead.version,
      state: 'appointment_requested',
      preferred_call_at: nextFuture,
      timezone: 'Asia/Kolkata'
    });
    assert.equal(u1.state, 'appointment_requested');
    assert.equal(u1.version, convRead.version + 1);

    // Stale version conflict
    await assert.rejects(() => updateConversation(contactWa[0].id, { version: convRead.version, state: 'collecting' }), e => e.status === 409);

    // Takeover then opted_out allowed; opted_out -> collecting rejected
    const u2 = await updateConversation(contactWa[0].id, { version: u1.version, state: 'human_takeover' });
    const u3 = await updateConversation(contactWa[0].id, { version: u2.version, state: 'opted_out' });
    await assert.rejects(() => updateConversation(contactWa[0].id, { version: u3.version, state: 'collecting' }), e => e.status === 409);

    // -----------------------------------------------------------------------
    // Task D08: Verify deleted lead produces 404 in getConversation
    // -----------------------------------------------------------------------
    await query('DELETE FROM appointments WHERE id=$1', [apptRows[0].id]);
    await assert.rejects(() => getConversation(apptWa.id), e => e.status === 404);
  } finally {
    // Clean up all synthetic records in sasta_pg05_val
    try {
      await query("DELETE FROM next_lead_conversations WHERE id IN (SELECT id FROM next_lead_conversations WHERE record_id = ANY($1) OR record_id = ANY($2))", [
        createdIds.contacts.length ? createdIds.contacts : ['-1'],
        createdIds.appointments.length ? createdIds.appointments : ['-1']
      ]).catch(() => {});
      if (createdIds.outbox.length) {
        await query('DELETE FROM next_mail_delivery_state WHERE outbox_id = ANY($1)', [createdIds.outbox]);
        await query('DELETE FROM next_mail_outbox WHERE id = ANY($1)', [createdIds.outbox]);
      }
      await query("DELETE FROM next_mail_dedup WHERE (kind='contact' AND record_id = ANY($1)) OR (kind='request' AND record_id = ANY($2)) OR (kind='system' AND record_id = ANY($3))", [
        createdIds.contacts.length ? createdIds.contacts : ['-1'],
        createdIds.appointments.length ? createdIds.appointments : ['-1'],
        createdIds.sysNotices.length ? createdIds.sysNotices : ['-1']
      ]);
      if (createdIds.sysNotices.length) await query('DELETE FROM next_system_notifications WHERE id = ANY($1)', [createdIds.sysNotices]);
      if (createdIds.appointments.length) await query('DELETE FROM appointments WHERE id = ANY($1)', [createdIds.appointments]);
      if (createdIds.contacts.length) await query('DELETE FROM contacts WHERE id = ANY($1)', [createdIds.contacts]);
      if (createdIds.services.length) await query('DELETE FROM services WHERE id = ANY($1)', [createdIds.services]);
      if (createdIds.projects.length) await query('DELETE FROM projects WHERE id = ANY($1)', [createdIds.projects]);
      if (createdIds.experience.length) await query('DELETE FROM experience WHERE id = ANY($1)', [createdIds.experience]);
      if (createdIds.education.length) await query('DELETE FROM education WHERE id = ANY($1)', [createdIds.education]);
      if (createdIds.prefExisted && createdIds.oldPolicy) {
        await query('UPDATE next_notification_preferences SET policy=$1::jsonb WHERE id=1', [JSON.stringify(createdIds.oldPolicy)]);
      } else {
        await query('DELETE FROM next_notification_preferences WHERE id=1');
      }
      await query('DELETE FROM next_booking_mutex WHERE id=2');
      const endWindow = Math.floor(Date.now() / 600000);
      const rateBuckets = [];
      for (let w = startWindow; w <= endWindow; w++) {
        for (const ip of rateIps) {
          rateBuckets.push(createHmac('sha256', process.env.RATE_LIMIT_SECRET).update(`leads:${ip}:${w}`).digest('hex'));
        }
      }
      if (rateBuckets.length) await query('DELETE FROM next_rate_limits WHERE bucket = ANY($1)', [rateBuckets]);
      // Verify clean tables
      for (const table of ['contacts', 'appointments', 'services', 'projects', 'experience', 'education', 'next_mail_outbox', 'next_mail_dedup', 'next_mail_delivery_state', 'next_system_notifications', 'next_lead_conversations', 'next_notification_preferences', 'next_rate_limits']) {
        const [r] = await query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(r.n, 0, `Synthetic cleanup incomplete for ${table}`);
      }
    } finally {
      restoreEnv(envSnapshot);
      await closePostgresDatabase();
    }
  }
});
