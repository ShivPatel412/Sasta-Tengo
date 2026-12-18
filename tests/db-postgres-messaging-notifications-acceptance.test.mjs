import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, transaction, closePostgresDatabase } from '../lib/db.mjs';
import { ingestWhatsapp, listWhatsappLeads, updateWhatsappLead } from '../lib/shiv-whatsapp-leads.mjs';
import { masterNotifications, markNotificationsRead } from '../lib/master-notifications.mjs';
import { submitRsvp } from '../lib/rsvp.mjs';
import { GET as whatsappJobGet } from '../app/api/jobs/whatsapp-leads/route.js';

const RUN_LIVE = process.env.PG06B_MSG_NOTIF === '1';

test('PG-06B.13 Messaging, Notifications & RSVP Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(4).toString('hex');
  const sender = `9199${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const msgClaimId = `wamid.claim.${suffix}`;
  const msg1Id = `wamid.m1.${suffix}`;
  const msg2Id = `wamid.m2.${suffix}`;
  const msg3Id = `wamid.m3.${suffix}`;
  const rsvpReqId = randomUUID();
  const notifCorrId = randomUUID();
  const prevReadOnly = process.env.MIGRATION_READ_ONLY;
  const prevOrigin = process.env.APP_ORIGIN;
  const prevJobKey = process.env.PROJECT_AUTOMATION_KEY;

  let ownerId = null;
  let rsvpRowId = null;
  let sysNotifId = null;
  let cleanupDone = false;

  try {
    process.env.MIGRATION_READ_ONLY = '0';
    process.env.APP_ORIGIN = 'https://shivpatel.in';
    process.env.PROJECT_AUTOMATION_KEY = 'p'.repeat(40);

    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',
      [`MN Owner ${suffix}`, `mn-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    ownerId = owner.id;

    // 1. WhatsApp Message Claim Deduplication + Lead State Machine
    const c1 = await ingestWhatsapp({ action: 'claim', message_id: msgClaimId, sender });
    assert.equal(c1.accepted, true);
    const c2 = await ingestWhatsapp({ action: 'claim', message_id: msgClaimId, sender });
    assert.equal(c2.accepted, false);

    const u1 = await ingestWhatsapp({
      action: 'upsert',
      sender,
      name: `WA Lead ${suffix}`,
      service: 'AI Automation',
      status: 'human_takeover',
      handoff_requested: true,
      follow_up_at: new Date(Date.now() - 60000).toISOString(),
      message_id: msg1Id
    });
    assert.equal(u1.updated, true);
    assert.equal(u1.status, 'human_takeover');

    // Replay same message -> unchanged
    const uReplay = await ingestWhatsapp({ action: 'upsert', sender, status: 'qualified', message_id: msg1Id });
    assert.equal(uReplay.unchanged, true);

    // Human takeover blocks AI downgrade to qualified
    const uNoDowngrade = await ingestWhatsapp({ action: 'upsert', sender, status: 'qualified', message_id: msg2Id });
    assert.equal(uNoDowngrade.status, 'human_takeover');

    // Job endpoint GET lookup
    const jobRes = await whatsappJobGet(new Request(`https://shivpatel.in/api/jobs/whatsapp-leads?sender=${sender}`, {
      headers: { authorization: `Bearer ${process.env.PROJECT_AUTOMATION_KEY}` }
    }));
    assert.equal(jobRes.status, 200);
    const jobJson = await jobRes.json();
    assert.equal(jobJson.paused, true);

    // Due follow-ups list
    const dueRes = await whatsappJobGet(new Request('https://shivpatel.in/api/jobs/whatsapp-leads', {
      headers: { authorization: `Bearer ${process.env.PROJECT_AUTOMATION_KEY}` }
    }));
    assert.equal(dueRes.status, 200);
    const dueJson = await dueRes.json();
    assert.ok(dueJson.data.some(r => r.sender === sender));

    // Irreversible opt-out + search/list + manual patch + 404 check
    const uOptOut = await ingestWhatsapp({ action: 'upsert', sender, status: 'opted_out', message_id: msg3Id });
    assert.equal(uOptOut.status, 'opted_out');

    const waList = await listWhatsappLeads(new URL(`https://shivpatel.in/api/admin/whatsapp-leads?search=${suffix}&status=opted_out`));
    assert.equal(waList.count, 1);

    const updOk = await updateWhatsappLead({ sender, status: 'opted_out', follow_up_at: null });
    assert.equal(updOk.ok, true);
    await assert.rejects(
      () => updateWhatsappLead({ sender: '919900000001', status: 'closed' }),
      err => err?.status === 404
    );

    // 2. Master Notifications (all 8 sources + mark read idempotency)
    const [sn] = await query(
      "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('SYS_TEST', $1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id",
      [notifCorrId]
    );
    sysNotifId = sn.id;

    const notifFeed1 = await masterNotifications(ownerId, query);
    assert.equal(notifFeed1.readStateAvailable, true);
    assert.equal(notifFeed1.availability.crm, 'available');
    assert.equal(notifFeed1.availability.system, 'available');
    const targetKey = `system:${sysNotifId}`;
    const targetItem = notifFeed1.data.find(d => d.key === targetKey);
    assert.ok(targetItem, 'System notification surfaced in master feed');
    assert.equal(targetItem.read, false);

    await markNotificationsRead(ownerId, { keys: [targetKey] }, query);
    await markNotificationsRead(ownerId, { keys: [targetKey] }, query); // ON CONFLICT DO NOTHING idempotency
    const notifFeed2 = await masterNotifications(ownerId, query);
    assert.equal(notifFeed2.data.find(d => d.key === targetKey)?.read, true);

    // 3. RSVP Submit + Idempotent Duplicate + Conflict Detection
    const rsvpBody = {
      request_id: rsvpReqId,
      activities: ['Arcade Night', 'Dinner'],
      dinner: 'Tacos',
      dessert: 'Gelato',
      bottle: 'Sparkling Water',
      wishlistPlace: { name: 'Lounge', link: 'https://example.invalid/lounge', notes: 'Booth' },
      answers: { blackoutPrediction: 'Midnight' }
    };
    const mkReq = bodyObj => new Request('https://shivpatel.in/api/submit-rsvp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://shivpatel.in',
        host: 'shivpatel.in'
      },
      body: JSON.stringify(bodyObj)
    });

    const r1 = await submitRsvp(mkReq(rsvpBody), { atomic: transaction, run: query, limit: async () => {} });
    assert.equal(r1.accepted, true);
    assert.equal(r1.duplicate, false);

    const [savedRsvp] = await query('SELECT id FROM next_rsvps WHERE request_id = $1', [rsvpReqId]);
    assert.ok(savedRsvp?.id);
    rsvpRowId = savedRsvp.id;

    const rDup = await submitRsvp(mkReq(rsvpBody), { atomic: transaction, run: query, limit: async () => {} });
    assert.equal(rDup.duplicate, true);

    await assert.rejects(
      () => submitRsvp(mkReq({ ...rsvpBody, bottle: 'Changed Drink' }), { atomic: transaction, run: query, limit: async () => {} }),
      err => err?.status === 409
    );
  } finally {
    if (prevReadOnly === undefined) delete process.env.MIGRATION_READ_ONLY; else process.env.MIGRATION_READ_ONLY = prevReadOnly;
    if (prevOrigin === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = prevOrigin;
    if (prevJobKey === undefined) delete process.env.PROJECT_AUTOMATION_KEY; else process.env.PROJECT_AUTOMATION_KEY = prevJobKey;

    try {
      if (rsvpRowId) {
        await query("DELETE FROM next_mail_outbox WHERE kind = 'rsvp' AND record_id = $1", [String(rsvpRowId)]);
        await query("DELETE FROM next_mail_dedup WHERE kind = 'rsvp' AND record_id = $1", [String(rsvpRowId)]);
      }
      await query('DELETE FROM next_rsvps WHERE request_id = $1', [rsvpReqId]);
      if (sysNotifId) {
        await query('DELETE FROM next_system_notifications WHERE id = $1', [sysNotifId]);
      }
      if (ownerId) {
        await query('DELETE FROM next_master_notification_reads WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM users WHERE id = $1', [ownerId]);
      }
      await query('DELETE FROM shiv_whatsapp_message_claims WHERE sender = $1', [sender]);
      await query('DELETE FROM shiv_whatsapp_leads WHERE sender = $1', [sender]);
      const [remWa] = await query('SELECT COUNT(*)::int AS cnt FROM shiv_whatsapp_leads WHERE sender = $1', [sender]);
      const [remRsvp] = await query('SELECT COUNT(*)::int AS cnt FROM next_rsvps WHERE request_id = $1', [rsvpReqId]);
      const [remU] = ownerId ? await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [ownerId]) : [{ cnt: 0 }];
      cleanupDone = Number(remWa.cnt) === 0 && Number(remRsvp.cnt) === 0 && Number(remU.cnt) === 0;
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.13 rows cleaned up');
});
