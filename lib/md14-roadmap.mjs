import { createHash } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';

export const goalCategories = ['career', 'business', 'financial', 'learning', 'personal'];
export const goalTimeframes = ['daily', 'weekly', 'monthly', 'quarterly', 'annual'];
export const goalStatuses = ['active', 'completed', 'on_hold', 'archived'];
export const learningTypes = ['course', 'topic', 'resource', 'study_task'];
export const learningStatuses = ['planned', 'in_progress', 'completed'];
export const habitSchedules = ['daily', 'weekly', 'custom'];

export const validRoadmapId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);
const optionalPositiveId = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional();

export const goalCreateSchema = z.object({
  category: z.enum(goalCategories).default('personal'),
  timeframe: z.enum(goalTimeframes).default('quarterly'),
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(4000).default(''),
  target_date: z.iso.date().nullable().default(null),
  remind_at: z.iso.date().nullable().default(null),
  status: z.enum(goalStatuses).default('active'),
  progress_percent: z.number().int().min(0).max(100).default(0),
  linked_task_id: optionalPositiveId,
  linked_workspace_id: optionalPositiveId,
  linked_job_id: optionalPositiveId,
  linked_business_goal_id: optionalPositiveId
}).strict();

export const goalUpdateSchema = z.object({
  category: z.enum(goalCategories).optional(),
  timeframe: z.enum(goalTimeframes).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(4000).optional(),
  target_date: z.iso.date().nullable().optional(),
  remind_at: z.iso.date().nullable().optional(),
  status: z.enum(goalStatuses).optional(),
  progress_percent: z.number().int().min(0).max(100).optional(),
  linked_task_id: optionalPositiveId,
  linked_workspace_id: optionalPositiveId,
  linked_job_id: optionalPositiveId,
  linked_business_goal_id: optionalPositiveId,
  version: z.number().int().positive()
}).strict();

export const milestoneCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  target_metric: z.string().trim().max(160).default(''),
  is_completed: z.boolean().default(false),
  due_date: z.iso.date().nullable().default(null),
  linked_task_id: optionalPositiveId
}).strict();

export const milestoneToggleSchema = z.object({
  is_completed: z.boolean(),
  version: z.number().int().positive()
}).strict();

export const learningCreateSchema = z.object({
  goal_id: optionalPositiveId,
  item_type: z.enum(learningTypes).default('course'),
  title: z.string().trim().min(1).max(255),
  provider_or_url: z.string().trim().max(512).refine(
    v => v === '' || !/^javascript:/i.test(v),
    'Invalid URL scheme.'
  ).default(''),
  status: z.enum(learningStatuses).default('planned'),
  progress_percent: z.number().int().min(0).max(100).default(0),
  notes: z.string().trim().max(2000).default('')
}).strict();

export const skillCreateSchema = z.object({
  skill_name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(80).default(''),
  current_level: z.number().int().min(1).max(10).default(1),
  target_level: z.number().int().min(1).max(10).default(5),
  learning_activities: z.string().trim().max(1000).default(''),
  linked_workspace_id: optionalPositiveId,
  notes: z.string().trim().max(1000).default('')
}).strict().superRefine((val, ctx) => {
  if (val.target_level < val.current_level) {
    ctx.addIssue({ code: 'custom', path: ['target_level'], message: 'Target level must be >= current level.' });
  }
});

export const habitCreateSchema = z.object({
  goal_id: optionalPositiveId,
  title: z.string().trim().min(1).max(255),
  schedule_type: z.enum(habitSchedules).default('daily'),
  target_per_week: z.number().int().min(1).max(14).default(5)
}).strict();

export const habitCheckinSchema = z.object({
  completed_date: z.iso.date(),
  notes: z.string().trim().max(255).default('')
}).strict();

export const journalCreateSchema = z.object({
  goal_id: optionalPositiveId,
  entry_date: z.iso.date(),
  title: z.string().trim().min(1).max(255),
  reflection: z.string().trim().min(1).max(15000),
  mood_or_focus: z.string().trim().max(80).default('')
}).strict();

function isoDate(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function deterministicUuid(seed) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function verifyGoalReferences(owner, input, run = query) {
  if (input.linked_task_id) {
    const r = await run(dialectSql('SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?', 'SELECT id FROM next_workspace_tasks WHERE id=$1 AND owner_id=$2'), [String(input.linked_task_id), owner]);
    if (!r.length) throw new HttpError(404, 'Linked task not found.');
  }
  if (input.linked_workspace_id) {
    const r = await run(dialectSql('SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?', 'SELECT id FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'), [String(input.linked_workspace_id), owner]);
    if (!r.length) throw new HttpError(404, 'Linked project workspace not found.');
  }
  if (input.linked_job_id) {
    const r = await run(dialectSql('SELECT id FROM next_job_tracker_jobs WHERE id=? AND owner_id=?', 'SELECT id FROM next_job_tracker_jobs WHERE id=$1 AND owner_id=$2'), [String(input.linked_job_id), owner]);
    if (!r.length) throw new HttpError(404, 'Linked job record not found.');
  }
  if (input.linked_business_goal_id) {
    const r = await run(dialectSql('SELECT id FROM next_business_goals WHERE id=? AND owner_id=?', 'SELECT id FROM next_business_goals WHERE id=$1 AND owner_id=$2'), [String(input.linked_business_goal_id), owner]);
    if (!r.length) throw new HttpError(404, 'Linked business goal not found.');
  }
}

export function calculateMilestoneProgress(milestones) {
  if (!milestones.length) return null;
  const done = milestones.filter(m => Number(m.is_completed) === 1 || m.is_completed === true).length;
  return Math.round((done / milestones.length) * 100);
}

export async function getRoadmapOverview(owner, run = query) {
  const [goals, milestones, learning, skills, habits, recentHabitLogs, journalCount] = await Promise.all([
    run(dialectSql('SELECT * FROM next_personal_goals WHERE owner_id=? ORDER BY updated_at DESC', 'SELECT * FROM next_personal_goals WHERE owner_id=$1 ORDER BY updated_at DESC'), [owner]),
    run(dialectSql('SELECT id, goal_id, is_completed FROM next_personal_milestones WHERE owner_id=?', 'SELECT id, goal_id, is_completed FROM next_personal_milestones WHERE owner_id=$1'), [owner]),
    run(dialectSql('SELECT status, progress_percent FROM next_learning_items WHERE owner_id=?', 'SELECT status, progress_percent FROM next_learning_items WHERE owner_id=$1'), [owner]),
    run(dialectSql('SELECT current_level, target_level FROM next_personal_skills WHERE owner_id=?', 'SELECT current_level, target_level FROM next_personal_skills WHERE owner_id=$1'), [owner]),
    run(dialectSql('SELECT id, is_active FROM next_personal_habits WHERE owner_id=?', 'SELECT id, is_active FROM next_personal_habits WHERE owner_id=$1'), [owner]),
    run(dialectSql(
      'SELECT COUNT(*) AS c FROM next_personal_habit_logs WHERE owner_id=? AND completed_date >= DATE_SUB(UTC_DATE(), INTERVAL 7 DAY)',
      "SELECT COUNT(*) AS c FROM next_personal_habit_logs WHERE owner_id=$1 AND completed_date >= ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date - INTERVAL '7 days')"
    ), [owner]),
    run(dialectSql('SELECT COUNT(*) AS c FROM next_personal_journal WHERE owner_id=?', 'SELECT COUNT(*) AS c FROM next_personal_journal WHERE owner_id=$1'), [owner])
  ]);

  const activeGoals = goals.filter(g => g.status === 'active');
  const completedGoals = goals.filter(g => g.status === 'completed');
  const completedMs = milestones.filter(m => m.is_completed === true || Number(m.is_completed) === 1).length;
  const avgGoalProgress = activeGoals.length
    ? Math.round(activeGoals.reduce((acc, g) => acc + Number(g.progress_percent || 0), 0) / activeGoals.length)
    : 0;
  const avgLearningProgress = learning.length
    ? Math.round(learning.reduce((acc, l) => acc + Number(l.progress_percent || 0), 0) / learning.length)
    : 0;

  return {
    metrics: {
      total_goals: goals.length,
      active_goals: activeGoals.length,
      completed_goals: completedGoals.length,
      avg_goal_progress_percent: avgGoalProgress,
      total_milestones: milestones.length,
      completed_milestones: completedMs,
      learning_items: learning.length,
      avg_learning_progress_percent: avgLearningProgress,
      skills_tracked: skills.length,
      active_habits: habits.filter(h => h.is_active === true || Number(h.is_active) === 1).length,
      habit_checkins_7d: Number(recentHabitLogs?.[0]?.c || 0),
      journal_entries: Number(journalCount?.[0]?.c || 0)
    },
    analytics: {
      goals_by_category: goalCategories.map(cat => ({
        category: cat,
        count: goals.filter(g => g.category === cat).length,
        completed: goals.filter(g => g.category === cat && g.status === 'completed').length
      })),
      due_goal_reminders: goals.filter(g => g.remind_at && isoDate(g.remind_at) <= new Date().toISOString().slice(0, 10) && g.status === 'active').length
    }
  };
}

export async function listRoadmapWorkspace(owner, url, run = query) {
  const pg = isPg();
  const category = (url.searchParams.get('category') || '').trim();
  const timeframe = (url.searchParams.get('timeframe') || '').trim();
  const status = (url.searchParams.get('status') || '').trim();

  const wb = whereBuilder(pg);
  wb.add('owner_id = ?', p => `owner_id = ${p}`, owner);
  if (category && category !== 'all') {
    if (!goalCategories.includes(category)) throw new HttpError(400, 'Invalid goal category.');
    wb.add('category = ?', p => `category = ${p}`, category);
  }
  if (timeframe && timeframe !== 'all') {
    if (!goalTimeframes.includes(timeframe)) throw new HttpError(400, 'Invalid goal timeframe.');
    wb.add('timeframe = ?', p => `timeframe = ${p}`, timeframe);
  }
  if (status && status !== 'all') {
    if (!goalStatuses.includes(status)) throw new HttpError(400, 'Invalid goal status.');
    wb.add('status = ?', p => `status = ${p}`, status);
  }

  const [goals, milestones, learning, skills, habits, habitLogs, journal, tasks, workspaces, jobs, bizGoals] = await Promise.all([
    run(`SELECT * FROM next_personal_goals ${wb.where()} ORDER BY updated_at DESC, id DESC LIMIT 100`, wb.values),
    run(dialectSql('SELECT * FROM next_personal_milestones WHERE owner_id=? ORDER BY id ASC', 'SELECT * FROM next_personal_milestones WHERE owner_id=$1 ORDER BY id ASC'), [owner]),
    run(dialectSql('SELECT * FROM next_learning_items WHERE owner_id=? ORDER BY updated_at DESC, id DESC LIMIT 100', 'SELECT * FROM next_learning_items WHERE owner_id=$1 ORDER BY updated_at DESC, id DESC LIMIT 100'), [owner]),
    run(dialectSql('SELECT * FROM next_personal_skills WHERE owner_id=? ORDER BY id DESC LIMIT 100', 'SELECT * FROM next_personal_skills WHERE owner_id=$1 ORDER BY id DESC LIMIT 100'), [owner]),
    run(dialectSql('SELECT * FROM next_personal_habits WHERE owner_id=? ORDER BY id DESC LIMIT 100', 'SELECT * FROM next_personal_habits WHERE owner_id=$1 ORDER BY id DESC LIMIT 100'), [owner]),
    run(dialectSql('SELECT * FROM next_personal_habit_logs WHERE owner_id=? ORDER BY completed_date DESC LIMIT 200', 'SELECT * FROM next_personal_habit_logs WHERE owner_id=$1 ORDER BY completed_date DESC LIMIT 200'), [owner]),
    run(dialectSql('SELECT * FROM next_personal_journal WHERE owner_id=? ORDER BY entry_date DESC, id DESC LIMIT 50', 'SELECT * FROM next_personal_journal WHERE owner_id=$1 ORDER BY entry_date DESC, id DESC LIMIT 50'), [owner]),
    run(dialectSql('SELECT id, title, status FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title, status FROM next_workspace_tasks WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => []),
    run(dialectSql('SELECT id, title, lifecycle_state FROM next_project_workspaces WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title, lifecycle_state FROM next_project_workspaces WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => []),
    run(dialectSql('SELECT id, company, role_title FROM next_job_tracker_jobs WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, company, role_title FROM next_job_tracker_jobs WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => []),
    run(dialectSql('SELECT id, title, status FROM next_business_goals WHERE owner_id=? ORDER BY id DESC LIMIT 40', 'SELECT id, title, status FROM next_business_goals WHERE owner_id=$1 ORDER BY id DESC LIMIT 40'), [owner]).catch(() => [])
  ]);

  return {
    goals: goals.map(g => ({
      ...g,
      id: String(g.id),
      target_date: isoDate(g.target_date),
      remind_at: isoDate(g.remind_at),
      progress_percent: Number(g.progress_percent),
      linked_task_id: g.linked_task_id ? String(g.linked_task_id) : null,
      linked_workspace_id: g.linked_workspace_id ? String(g.linked_workspace_id) : null,
      linked_job_id: g.linked_job_id ? String(g.linked_job_id) : null,
      linked_business_goal_id: g.linked_business_goal_id ? String(g.linked_business_goal_id) : null,
      version: Number(g.version),
      milestones: milestones
        .filter(m => String(m.goal_id) === String(g.id))
        .map(m => ({ ...m, id: String(m.id), goal_id: String(m.goal_id), is_completed: Boolean(m.is_completed), due_date: isoDate(m.due_date), version: Number(m.version) }))
    })),
    learning: learning.map(l => ({ ...l, id: String(l.id), goal_id: l.goal_id ? String(l.goal_id) : null, progress_percent: Number(l.progress_percent), version: Number(l.version) })),
    skills: skills.map(s => ({ ...s, id: String(s.id), linked_workspace_id: s.linked_workspace_id ? String(s.linked_workspace_id) : null, version: Number(s.version) })),
    habits: habits.map(h => ({
      ...h,
      id: String(h.id),
      goal_id: h.goal_id ? String(h.goal_id) : null,
      is_active: Boolean(h.is_active),
      checkins: habitLogs.filter(log => String(log.habit_id) === String(h.id)).map(log => ({ ...log, id: String(log.id), completed_date: isoDate(log.completed_date) }))
    })),
    journal: journal.map(j => ({ ...j, id: String(j.id), goal_id: j.goal_id ? String(j.goal_id) : null, entry_date: isoDate(j.entry_date) })),
    available_links: {
      tasks: tasks.map(t => ({ id: String(t.id), title: t.title })),
      workspaces: workspaces.map(w => ({ id: String(w.id), title: w.title })),
      jobs: jobs.map(j => ({ id: String(j.id), title: `${j.company}: ${j.role_title}` })),
      business_goals: bizGoals.map(b => ({ id: String(b.id), title: b.title }))
    }
  };
}

export async function createGoal(owner, rawInput, run = query) {
  const pg = isPg();
  const input = goalCreateSchema.parse(rawInput);
  await verifyGoalReferences(owner, input, run);
  const res = await run(dialectSql(`
    INSERT INTO next_personal_goals (
      owner_id, category, timeframe, title, description, target_date, remind_at, status, progress_percent,
      linked_task_id, linked_workspace_id, linked_job_id, linked_business_goal_id, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_personal_goals (
      owner_id, category, timeframe, title, description, target_date, remind_at, status, progress_percent,
      linked_task_id, linked_workspace_id, linked_job_id, linked_business_goal_id, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, input.category, input.timeframe, input.title, input.description, input.target_date, input.remind_at,
    input.status, input.progress_percent,
    input.linked_task_id ? String(input.linked_task_id) : null,
    input.linked_workspace_id ? String(input.linked_workspace_id) : null,
    input.linked_job_id ? String(input.linked_job_id) : null,
    input.linked_business_goal_id ? String(input.linked_business_goal_id) : null
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_personal_goals WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_goals WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { goal: { ...row, id: String(row.id), target_date: isoDate(row.target_date), remind_at: isoDate(row.remind_at), version: Number(row.version) } };
}

export async function updateGoal(owner, goalId, rawInput, run = query) {
  if (!validRoadmapId(String(goalId))) throw new HttpError(404, 'Goal not found.');
  const input = goalUpdateSchema.parse(rawInput);
  const rows = await run(dialectSql('SELECT * FROM next_personal_goals WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_goals WHERE id=$1 AND owner_id=$2'), [goalId, owner]);
  if (!rows.length) throw new HttpError(404, 'Goal not found.');
  const cur = rows[0];
  if (Number(cur.version) !== input.version) throw new HttpError(409, 'Version conflict on goal.');
  await verifyGoalReferences(owner, input, run);

  await run(dialectSql(`
    UPDATE next_personal_goals SET
      category=?, timeframe=?, title=?, description=?, target_date=?, remind_at=?, status=?, progress_percent=?,
      linked_task_id=?, linked_workspace_id=?, linked_job_id=?, linked_business_goal_id=?,
      version=version+1, updated_at=UTC_TIMESTAMP()
    WHERE id=? AND owner_id=? AND version=?
  `, `
    UPDATE next_personal_goals SET
      category=$1, timeframe=$2, title=$3, description=$4, target_date=$5, remind_at=$6, status=$7, progress_percent=$8,
      linked_task_id=$9, linked_workspace_id=$10, linked_job_id=$11, linked_business_goal_id=$12,
      version=version+1, updated_at=CURRENT_TIMESTAMP
    WHERE id=$13 AND owner_id=$14 AND version=$15
  `), [
    input.category ?? cur.category,
    input.timeframe ?? cur.timeframe,
    input.title ?? cur.title,
    input.description ?? cur.description,
    input.target_date === undefined ? isoDate(cur.target_date) : input.target_date,
    input.remind_at === undefined ? isoDate(cur.remind_at) : input.remind_at,
    input.status ?? cur.status,
    input.progress_percent ?? cur.progress_percent,
    input.linked_task_id === undefined ? cur.linked_task_id : (input.linked_task_id ? String(input.linked_task_id) : null),
    input.linked_workspace_id === undefined ? cur.linked_workspace_id : (input.linked_workspace_id ? String(input.linked_workspace_id) : null),
    input.linked_job_id === undefined ? cur.linked_job_id : (input.linked_job_id ? String(input.linked_job_id) : null),
    input.linked_business_goal_id === undefined ? cur.linked_business_goal_id : (input.linked_business_goal_id ? String(input.linked_business_goal_id) : null),
    goalId, owner, input.version
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_personal_goals WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_goals WHERE id=$1 AND owner_id=$2'), [goalId, owner]);
  return { goal: { ...row, id: String(row.id), version: Number(row.version) } };
}

export async function addMilestone(owner, goalId, rawInput, withTransaction = transaction) {
  if (!validRoadmapId(String(goalId))) throw new HttpError(404, 'Goal not found.');
  const pg = isPg();
  const input = milestoneCreateSchema.parse(rawInput);

  return withTransaction(async connection => {
    const g = await query(dialectSql('SELECT id FROM next_personal_goals WHERE id=? AND owner_id=? FOR UPDATE', 'SELECT id FROM next_personal_goals WHERE id=$1 AND owner_id=$2 FOR UPDATE'), [goalId, owner], connection);
    if (!g.length) throw new HttpError(404, 'Goal not found.');
    const res = await query(dialectSql(`
      INSERT INTO next_personal_milestones (owner_id, goal_id, title, target_metric, is_completed, due_date, linked_task_id, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_personal_milestones (owner_id, goal_id, title, target_metric, is_completed, due_date, linked_task_id, version, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `), [owner, goalId, input.title, input.target_metric, pg ? Boolean(input.is_completed) : (input.is_completed ? 1 : 0), input.due_date, input.linked_task_id ? String(input.linked_task_id) : null], connection);

    const allMs = await query(dialectSql('SELECT is_completed FROM next_personal_milestones WHERE owner_id=? AND goal_id=?', 'SELECT is_completed FROM next_personal_milestones WHERE owner_id=$1 AND goal_id=$2'), [owner, goalId], connection);
    const pct = calculateMilestoneProgress(allMs);
    if (pct !== null) {
      await query(dialectSql('UPDATE next_personal_goals SET progress_percent=?, updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?', 'UPDATE next_personal_goals SET progress_percent=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND owner_id=$3'), [pct, goalId, owner], connection);
    }
    const [row] = await query(dialectSql('SELECT * FROM next_personal_milestones WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_milestones WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner], connection);
    return { milestone: { ...row, id: String(row.id), is_completed: Boolean(row.is_completed) }, goal_progress_percent: pct };
  });
}

export async function toggleMilestone(owner, goalId, msId, rawInput, withTransaction = transaction) {
  if (!validRoadmapId(String(goalId)) || !validRoadmapId(String(msId))) throw new HttpError(404, 'Milestone not found.');
  const pg = isPg();
  const input = milestoneToggleSchema.parse(rawInput);

  return withTransaction(async connection => {
    const rows = await query(dialectSql('SELECT * FROM next_personal_milestones WHERE id=? AND goal_id=? AND owner_id=? FOR UPDATE', 'SELECT * FROM next_personal_milestones WHERE id=$1 AND goal_id=$2 AND owner_id=$3 FOR UPDATE'), [msId, goalId, owner], connection);
    if (!rows.length) throw new HttpError(404, 'Milestone not found.');
    if (Number(rows[0].version) !== input.version) throw new HttpError(409, 'Version conflict on milestone.');

    await query(dialectSql(
      'UPDATE next_personal_milestones SET is_completed=?, version=version+1, updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?',
      'UPDATE next_personal_milestones SET is_completed=$1, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND owner_id=$3'
    ), [pg ? Boolean(input.is_completed) : (input.is_completed ? 1 : 0), msId, owner], connection);
    const allMs = await query(dialectSql('SELECT is_completed FROM next_personal_milestones WHERE owner_id=? AND goal_id=?', 'SELECT is_completed FROM next_personal_milestones WHERE owner_id=$1 AND goal_id=$2'), [owner, goalId], connection);
    const pct = calculateMilestoneProgress(allMs);
    if (pct !== null) {
      await query(dialectSql('UPDATE next_personal_goals SET progress_percent=?, updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?', 'UPDATE next_personal_goals SET progress_percent=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND owner_id=$3'), [pct, goalId, owner], connection);
    }
    const [row] = await query(dialectSql('SELECT * FROM next_personal_milestones WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_milestones WHERE id=$1 AND owner_id=$2'), [msId, owner], connection);
    return { milestone: { ...row, id: String(row.id), is_completed: Boolean(row.is_completed), version: Number(row.version) }, goal_progress_percent: pct };
  });
}

export async function createLearningItem(owner, rawInput, run = query) {
  const pg = isPg();
  const input = learningCreateSchema.parse(rawInput);
  const res = await run(dialectSql(`
    INSERT INTO next_learning_items (owner_id, goal_id, item_type, title, provider_or_url, status, progress_percent, notes, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_learning_items (owner_id, goal_id, item_type, title, provider_or_url, status, progress_percent, notes, version, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, input.goal_id ? String(input.goal_id) : null, input.item_type, input.title, input.provider_or_url, input.status, input.progress_percent, input.notes]);
  const [row] = await run(dialectSql('SELECT * FROM next_learning_items WHERE id=? AND owner_id=?', 'SELECT * FROM next_learning_items WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { learning_item: { ...row, id: String(row.id) } };
}

export async function createSkillItem(owner, rawInput, run = query) {
  const pg = isPg();
  const input = skillCreateSchema.parse(rawInput);
  if (input.linked_workspace_id) {
    const r = await run(dialectSql('SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?', 'SELECT id FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'), [String(input.linked_workspace_id), owner]);
    if (!r.length) throw new HttpError(404, 'Linked project workspace not found.');
  }
  const res = await run(dialectSql(`
    INSERT INTO next_personal_skills (owner_id, skill_name, category, current_level, target_level, learning_activities, linked_workspace_id, notes, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_personal_skills (owner_id, skill_name, category, current_level, target_level, learning_activities, linked_workspace_id, notes, version, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, input.skill_name, input.category, input.current_level, input.target_level, input.learning_activities, input.linked_workspace_id ? String(input.linked_workspace_id) : null, input.notes]);
  const [row] = await run(dialectSql('SELECT * FROM next_personal_skills WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_skills WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { skill: { ...row, id: String(row.id) } };
}

export async function createHabit(owner, rawInput, run = query) {
  const pg = isPg();
  const input = habitCreateSchema.parse(rawInput);
  const res = await run(dialectSql(`
    INSERT INTO next_personal_habits (owner_id, goal_id, title, schedule_type, target_per_week, is_active, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_personal_habits (owner_id, goal_id, title, schedule_type, target_per_week, is_active, version, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, input.goal_id ? String(input.goal_id) : null, input.title, input.schedule_type, input.target_per_week]);
  const [row] = await run(dialectSql('SELECT * FROM next_personal_habits WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_habits WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { habit: { ...row, id: String(row.id) } };
}

export async function checkinHabit(owner, habitId, rawInput, run = query) {
  if (!validRoadmapId(String(habitId))) throw new HttpError(404, 'Habit not found.');
  const input = habitCheckinSchema.parse(rawInput);
  const h = await run(dialectSql('SELECT id FROM next_personal_habits WHERE id=? AND owner_id=?', 'SELECT id FROM next_personal_habits WHERE id=$1 AND owner_id=$2'), [habitId, owner]);
  if (!h.length) throw new HttpError(404, 'Habit not found.');
  await run(dialectSql(`
    INSERT INTO next_personal_habit_logs (owner_id, habit_id, completed_date, notes, created_at)
    VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE notes = VALUES(notes)
  `, `
    INSERT INTO next_personal_habit_logs (owner_id, habit_id, completed_date, notes, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (owner_id, habit_id, completed_date)
    DO UPDATE SET notes = EXCLUDED.notes
  `), [owner, habitId, input.completed_date, input.notes]);
  return { ok: true, habit_id: String(habitId), completed_date: input.completed_date };
}

export async function createJournalEntry(owner, rawInput, run = query) {
  const pg = isPg();
  const input = journalCreateSchema.parse(rawInput);
  const res = await run(dialectSql(`
    INSERT INTO next_personal_journal (owner_id, goal_id, entry_date, title, reflection, mood_or_focus, created_at)
    VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_personal_journal (owner_id, goal_id, entry_date, title, reflection, mood_or_focus, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, input.goal_id ? String(input.goal_id) : null, input.entry_date, input.title, input.reflection, input.mood_or_focus]);
  const [row] = await run(dialectSql('SELECT * FROM next_personal_journal WHERE id=? AND owner_id=?', 'SELECT * FROM next_personal_journal WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { entry: { ...row, id: String(row.id), entry_date: isoDate(row.entry_date) } };
}

export async function syncDueGoalReminders(owner, run = query) {
  const pg = isPg();
  const dueGoals = await run(dialectSql(
    "SELECT id, title, remind_at FROM next_personal_goals WHERE owner_id=? AND status='active' AND remind_at IS NOT NULL AND remind_at <= UTC_DATE() LIMIT 20",
    "SELECT id, title, remind_at FROM next_personal_goals WHERE owner_id=$1 AND status='active' AND remind_at IS NOT NULL AND remind_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date LIMIT 20"
  ), [owner]);
  let queued = 0;
  for (const g of dueGoals) {
    const corr = deterministicUuid(`roadmap-goal:${owner}:${g.id}:${isoDate(g.remind_at)}`);
    const res = await run(dialectSql(
      "INSERT IGNORE INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('ROADMAP_GOAL_DUE', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
      "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('ROADMAP_GOAL_DUE', $1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id"
    ), [corr]);
    if (affectedCount(res, pg) > 0) queued++;
  }
  return { checked_due_goals: dueGoals.length, notifications_recorded: queued, external_delivery_disabled: true };
}
