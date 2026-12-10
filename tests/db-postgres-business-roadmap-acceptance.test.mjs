import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import {
  getBusinessOverview,
  listBusinesses,
  getBusinessDetail,
  createBusiness,
  updateBusiness,
  addBusinessOffering,
  addBusinessLedgerEntry,
  addBusinessGoal,
  updateBusinessGoal,
  addBusinessLink,
  exportBusinessLedgerCsv
} from '../lib/md13-business.mjs';
import {
  getRoadmapOverview,
  listRoadmapWorkspace,
  createGoal,
  updateGoal,
  addMilestone,
  toggleMilestone,
  createLearningItem,
  createSkillItem,
  createHabit,
  checkinHabit,
  createJournalEntry,
  syncDueGoalReminders
} from '../lib/md14-roadmap.mjs';

const RUN_LIVE = process.env.PG06B_BIZ_ROADMAP === '1';

function deterministicUuid(seed) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

test('PG-06B.11 Business Hub & Personal Roadmap Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const todayIso = new Date().toISOString().slice(0, 10);
  let ownerId = null;
  let leadId = null;
  let remCorrId = null;
  let cleanupDone = false;

  try {
    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',
      [`BR Owner ${suffix}`, `br-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    ownerId = owner.id;

    const leadUuid = randomUUID();
    const [lead] = await query(
      "INSERT INTO next_crm_leads(id,title,stage,estimated_value,currency,created_at,updated_at) VALUES($1,$2,'qualified',5000.00,'INR',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id",
      [leadUuid, `Synthetic Biz Lead ${suffix}`]
    );
    leadId = lead.id;

    // 1. Business Workspace CRUD + Optimistic Conflict + Search
    const { business } = await createBusiness(ownerId, {
      name: `Sasta Studio ${suffix}`,
      description: 'Independent software consultancy',
      industry: 'software',
      lifecycle: 'active',
      website_url: 'https://studio.example.invalid',
      goals_summary: 'Scale recurring consulting',
      startup_plan: { monetization_model: 'Retainer + Sprint pricing' }
    });
    assert.equal(business.version, 1);

    const { business: bizUpd } = await updateBusiness(ownerId, business.id, {
      version: 1,
      lifecycle: 'scaling'
    });
    assert.equal(bizUpd.version, 2);

    await assert.rejects(
      () => updateBusiness(ownerId, business.id, { version: 1, lifecycle: 'paused' }),
      err => err?.status === 409
    );

    const { offering } = await addBusinessOffering(ownerId, business.id, {
      kind: 'service',
      name: 'PG Migration Audit',
      estimated_price: 25000,
      currency: 'INR',
      dev_status: 'ready'
    });
    assert.ok(offering.id);

    // Ledger entries (paid revenue vs pending vs recurring expense + separate currency)
    await addBusinessLedgerEntry(ownerId, business.id, {
      entry_type: 'revenue',
      title: 'Sprint 1 Retainer',
      amount: 10000.5,
      currency: 'INR',
      payment_status: 'paid',
      is_recurring: false,
      entry_date: todayIso
    });
    await addBusinessLedgerEntry(ownerId, business.id, {
      entry_type: 'expense',
      title: 'Cloud Infrastructure',
      amount: 120.25,
      currency: 'USD',
      payment_status: 'recurring',
      is_recurring: true,
      recurrence_interval: 'monthly',
      entry_date: todayIso
    });

    const { goal: bizGoal } = await addBusinessGoal(ownerId, business.id, {
      goal_type: 'revenue',
      title: 'Q4 MRR Target',
      target_value: '50000 INR',
      current_value: '10000 INR',
      status: 'in_progress'
    });
    const { goal: bizGoalUpd } = await updateBusinessGoal(ownerId, business.id, bizGoal.id, {
      version: 1,
      current_value: '25000 INR'
    });
    assert.equal(bizGoalUpd.version, 2);

    // Link business -> CRM lead (initial + ON CONFLICT DO UPDATE)
    const link1 = await addBusinessLink(ownerId, business.id, {
      target_type: 'crm_lead',
      target_id: String(leadId),
      relation_label: 'initial'
    });
    assert.equal(link1.links.length, 1);
    const link2 = await addBusinessLink(ownerId, business.id, {
      target_type: 'crm_lead',
      target_id: String(leadId),
      relation_label: 'enterprise_pipeline'
    });
    assert.equal(link2.links.length, 1);
    assert.equal(link2.links[0].relation_label, 'enterprise_pipeline');

    const bizOv = await getBusinessOverview(
      ownerId,
      new URL(`https://local.test/api/admin/business/overview?date_from=${todayIso}&date_to=${todayIso}`)
    );
    assert.equal(bizOv.metrics.total_businesses, 1);
    assert.equal(bizOv.metrics.active_businesses, 1);
    assert.equal(bizOv.metrics.linked_opportunities, 1);
    assert.equal(bizOv.financials.currencies.INR.collected_revenue, '10000.50');
    assert.equal(bizOv.financials.currencies.INR.pipeline_estimate_unverified, '5000.00');
    assert.equal(bizOv.financials.currencies.USD.expenses, '120.25');

    const bizList = await listBusinesses(ownerId, new URL(`https://local.test/api/admin/business?lifecycle=scaling&search=${suffix}`));
    assert.equal(bizList.count, 1);

    const bizDetail = await getBusinessDetail(ownerId, business.id);
    assert.equal(bizDetail.offerings.length, 1);
    assert.equal(bizDetail.ledger.length, 2);
    assert.equal(bizDetail.goals.length, 1);

    const csvOut = await exportBusinessLedgerCsv(ownerId);
    assert.equal(csvOut.row_count, 2);
    assert.ok(csvOut.csv.includes('Sprint 1 Retainer'));

    // 2. Personal Roadmap (Goals, Milestones, Learning, Skills, Habits, Journal, Reminders)
    const { goal: pGoal } = await createGoal(ownerId, {
      category: 'business',
      timeframe: 'quarterly',
      title: `Launch PG Stack ${suffix}`,
      description: 'Complete dual-dialect validation',
      target_date: todayIso,
      remind_at: todayIso,
      status: 'active',
      linked_business_goal_id: bizGoal.id
    });
    assert.equal(pGoal.version, 1);

    const { goal: pGoalUpd } = await updateGoal(ownerId, pGoal.id, {
      version: 1,
      description: 'Updated goal description'
    });
    assert.equal(pGoalUpd.version, 2);
    await assert.rejects(
      () => updateGoal(ownerId, pGoal.id, { version: 1, title: 'stale' }),
      err => err?.status === 409
    );

    const m1 = await addMilestone(ownerId, pGoal.id, {
      title: 'Schema validated',
      target_metric: '102 tables',
      is_completed: true
    });
    assert.equal(m1.goal_progress_percent, 100);
    const m2 = await addMilestone(ownerId, pGoal.id, {
      title: 'Backend switched',
      target_metric: '17 modules',
      is_completed: false
    });
    assert.equal(m2.goal_progress_percent, 50);

    const toggled = await toggleMilestone(ownerId, pGoal.id, m2.milestone.id, {
      version: 1,
      is_completed: true
    });
    assert.equal(toggled.goal_progress_percent, 100);
    await assert.rejects(
      () => toggleMilestone(ownerId, pGoal.id, m2.milestone.id, { version: 1, is_completed: false }),
      err => err?.status === 409
    );

    await createLearningItem(ownerId, {
      goal_id: pGoal.id,
      item_type: 'course',
      title: 'PostgreSQL Internals',
      status: 'in_progress',
      progress_percent: 60
    });
    await createSkillItem(ownerId, {
      skill_name: 'PostgreSQL Tuning',
      category: 'databases',
      current_level: 3,
      target_level: 5
    });
    const { habit } = await createHabit(ownerId, {
      goal_id: pGoal.id,
      title: 'Daily SQL audit',
      schedule_type: 'daily',
      target_per_week: 7
    });
    await checkinHabit(ownerId, habit.id, { completed_date: todayIso, notes: 'First check' });
    const chk2 = await checkinHabit(ownerId, habit.id, { completed_date: todayIso, notes: 'Updated ON CONFLICT' });
    assert.equal(chk2.ok, true);

    await createJournalEntry(ownerId, {
      goal_id: pGoal.id,
      entry_date: todayIso,
      title: `Log ${suffix}`,
      reflection: 'All PG-06B.11 checks operational.',
      mood_or_focus: 'focused'
    });

    remCorrId = deterministicUuid(`roadmap-goal:${ownerId}:${pGoal.id}:${todayIso}`);
    const remSync1 = await syncDueGoalReminders(ownerId);
    assert.equal(remSync1.checked_due_goals, 1);
    assert.equal(remSync1.notifications_recorded, 1);
    const remSync2 = await syncDueGoalReminders(ownerId);
    assert.equal(remSync2.notifications_recorded, 0);

    const rmOv = await getRoadmapOverview(ownerId);
    assert.equal(rmOv.metrics.total_goals, 1);
    assert.equal(rmOv.metrics.active_habits, 1);
    assert.equal(rmOv.metrics.habit_checkins_7d, 1);
    assert.equal(rmOv.metrics.journal_entries, 1);

    const rmWs = await listRoadmapWorkspace(
      ownerId,
      new URL('https://local.test/api/admin/roadmap?category=business&timeframe=quarterly&status=active')
    );
    assert.equal(rmWs.goals.length, 1);
    assert.equal(rmWs.goals[0].milestones.length, 2);
    assert.equal(rmWs.habits[0].checkins[0].notes, 'Updated ON CONFLICT');
  } finally {
    try {
      if (remCorrId) {
        await query('DELETE FROM next_system_notifications WHERE correlation_id = $1', [remCorrId]);
      }
      if (ownerId) {
        await query('DELETE FROM next_personal_journal WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_personal_habit_logs WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_personal_habits WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_personal_skills WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_learning_items WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_personal_milestones WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_personal_goals WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_business_links WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_business_goals WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_business_ledger WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_business_offerings WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_businesses WHERE owner_id = $1', [ownerId]);
      }
      if (leadId) {
        await query('DELETE FROM next_crm_leads WHERE id = $1', [leadId]);
      }
      if (ownerId) {
        await query('DELETE FROM users WHERE id = $1', [ownerId]);
        const [r1] = await query('SELECT COUNT(*)::int AS cnt FROM next_businesses WHERE owner_id = $1', [ownerId]);
        const [r2] = await query('SELECT COUNT(*)::int AS cnt FROM next_personal_goals WHERE owner_id = $1', [ownerId]);
        const [r3] = await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [ownerId]);
        cleanupDone = Number(r1.cnt) === 0 && Number(r2.cnt) === 0 && Number(r3.cnt) === 0;
      }
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.11 rows cleaned up');
});
