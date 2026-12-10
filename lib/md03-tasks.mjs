import { createHash } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isDuplicateError, isPg, whereBuilder } from './dialect-sql.mjs';
import { crmNotificationStatus } from './crm-notifications.mjs';

export const md03TaskStages = ['todo', 'in_progress', 'review', 'on_hold', 'done'];
export const md03TaskPriorities = ['low', 'normal', 'high'];
export const md03RecurrenceFrequencies = ['daily', 'weekly', 'monthly'];

export const validTaskId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);
export const validUuid = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export const recurrenceRuleSchema = z.object({
  frequency: z.enum(md03RecurrenceFrequencies),
  interval: z.number().int().min(1).max(30).default(1),
  end_date: z.iso.date().nullable().optional()
}).strict();

const tagSchema = z.string().trim().min(1).max(32);

export const md03CreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(10000).default(''),
  project_name: z.string().trim().max(255).default(''),
  project_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  lead_id: z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).nullable().optional(),
  category: z.string().trim().max(64).default(''),
  tags: z.array(tagSchema).max(12).default([]),
  status: z.enum(md03TaskStages).default('todo'),
  priority: z.enum(md03TaskPriorities).default('normal'),
  start_date: z.iso.date().nullable().default(null),
  due_date: z.iso.date().nullable().default(null),
  estimated_minutes: z.number().int().min(0).max(100000).nullable().default(null),
  recurrence_rule: recurrenceRuleSchema.nullable().default(null)
}).strict().superRefine((val, ctx) => {
  if (val.start_date && val.due_date && val.due_date < val.start_date) {
    ctx.addIssue({ code: 'custom', path: ['due_date'], message: 'Due date cannot be earlier than start date.' });
  }
});

export const md03UpdateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(10000).optional(),
  project_name: z.string().trim().max(255).optional(),
  project_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  lead_id: z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).nullable().optional(),
  category: z.string().trim().max(64).optional(),
  tags: z.array(tagSchema).max(12).optional(),
  status: z.enum(md03TaskStages).optional(),
  priority: z.enum(md03TaskPriorities).optional(),
  start_date: z.iso.date().nullable().optional(),
  due_date: z.iso.date().nullable().optional(),
  estimated_minutes: z.number().int().min(0).max(100000).nullable().optional(),
  recurrence_rule: recurrenceRuleSchema.nullable().optional(),
  version: z.number().int().positive()
}).strict();

export const md03MoveSchema = z.object({
  status: z.enum(md03TaskStages),
  version: z.number().int().positive()
}).strict();

export const subtaskCreateSchema = z.object({
  title: z.string().trim().min(1).max(255)
}).strict();

export const subtaskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  is_completed: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(10000).optional(),
  version: z.number().int().positive()
}).strict();

export const dependencyCreateSchema = z.object({
  depends_on_task_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)])
}).strict();

export const manualTimeSchema = z.object({
  duration_minutes: z.number().int().min(1).max(1440),
  started_at: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?Z?$/).optional(),
  notes: z.string().trim().max(500).default('')
}).strict();

export const startTimerSchema = z.object({
  notes: z.string().trim().max(500).default('')
}).strict();

export const savedFilterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  filters: z.object({
    search: z.string().trim().max(255).optional(),
    status: z.enum(['all', ...md03TaskStages]).optional(),
    priority: z.enum(['all', ...md03TaskPriorities]).optional(),
    category: z.string().trim().max(64).optional(),
    project_id: z.string().max(32).optional(),
    lead_id: z.string().max(36).optional(),
    overdue_only: z.boolean().optional(),
    blocked_only: z.boolean().optional(),
    due_from: z.iso.date().or(z.literal('')).optional(),
    due_to: z.iso.date().or(z.literal('')).optional(),
    sort: z.enum(['due_asc', 'due_desc', 'priority_desc', 'updated_desc', 'created_desc']).optional()
  }).strict()
}).strict();

const MAX_SUBTASKS_PER_TASK = 100;

function parseJsonColumn(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return fallback; }
  }
  return value;
}

function normalizeTags(tags) {
  return [...new Set((tags || []).map(t => t.trim()).filter(Boolean))].slice(0, 12);
}

function toMysqlDateTime(input, pg = isPg()) {
  if (!input) return null;
  const iso = input.replace('T', ' ').replace(/Z$/, '');
  const base = iso.length === 16 ? `${iso}:00` : iso.slice(0, 19);
  return pg ? `${base.replace(' ', 'T')}Z` : base;
}

function formatTaskRow(row) {
  return {
    id: String(row.id),
    title: row.title,
    description: row.description || '',
    project_name: row.project_name || '',
    project_id: row.project_id ? String(row.project_id) : null,
    project_title: row.project_title || row.project_name || '',
    lead_id: row.lead_id || null,
    lead_title: row.lead_title || null,
    category: row.category || '',
    tags: parseJsonColumn(row.tags, []),
    status: row.status,
    priority: row.priority,
    start_date: row.start_date ? String(row.start_date).slice(0, 10) : null,
    due_date: row.due_date ? String(row.due_date).slice(0, 10) : null,
    estimated_minutes: row.estimated_minutes !== null && row.estimated_minutes !== undefined ? Number(row.estimated_minutes) : null,
    completed_at: row.completed_at || null,
    recurrence_rule: parseJsonColumn(row.recurrence_rule, null),
    recurrence_parent_id: row.recurrence_parent_id ? String(row.recurrence_parent_id) : null,
    recurrence_key: row.recurrence_key || null,
    subtask_total: Number(row.subtask_total || 0),
    subtask_done: Number(row.subtask_done || 0),
    blocked_by_count: Number(row.blocked_by_count || 0),
    is_blocked: Number(row.blocked_by_count || 0) > 0,
    tracked_seconds: Number(row.tracked_seconds || 0),
    running_timer_id: row.running_timer_id ? String(row.running_timer_id) : null,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

/** Detect if adding (taskId -> dependsOnTaskId) introduces a cycle via BFS. */
export function hasDependencyCycle(edges, taskId, dependsOnTaskId) {
  const from = String(taskId);
  const target = String(dependsOnTaskId);
  if (from === target) return true;
  const adjacency = new Map();
  for (const edge of edges) {
    const u = String(edge.task_id);
    const v = String(edge.depends_on_task_id);
    if (!adjacency.has(u)) adjacency.set(u, []);
    adjacency.get(u).push(v);
  }
  const visited = new Set([target]);
  const queue = [target];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === from) return true;
    for (const next of adjacency.get(current) || []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/** Calculate next YYYY-MM-DD occurrence date deterministically in UTC. */
export function computeNextOccurrenceDate(baseDateStr, rule) {
  const start = baseDateStr && /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr)
    ? new Date(`${baseDateStr}T00:00:00.000Z`)
    : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const interval = Math.max(1, Math.min(30, Number(rule?.interval || 1)));
  if (rule?.frequency === 'daily') {
    start.setUTCDate(start.getUTCDate() + interval);
  } else if (rule?.frequency === 'weekly') {
    start.setUTCDate(start.getUTCDate() + interval * 7);
  } else if (rule?.frequency === 'monthly') {
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() + interval);
    const maxDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, maxDay));
  } else {
    throw new HttpError(422, 'Unsupported recurrence frequency.');
  }
  return start.toISOString().slice(0, 10);
}

function deterministicUuid(seed) {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function resolveProjectAndLead(run, projectId, leadId) {
  let resolvedProjectId = null;
  let resolvedProjectTitle = null;
  let resolvedLeadId = null;
  if (projectId !== null && projectId !== undefined && String(projectId) !== '') {
    const pid = String(projectId);
    if (!validTaskId(pid)) throw new HttpError(422, 'Invalid project ID.');
    const [proj] = await run(dialectSql('SELECT id, title FROM projects WHERE id=?', 'SELECT id, title FROM projects WHERE id=$1'), [pid]);
    if (!proj) throw new HttpError(404, 'Linked project not found.');
    resolvedProjectId = String(proj.id);
    resolvedProjectTitle = proj.title;
  }
  if (leadId !== null && leadId !== undefined && String(leadId) !== '') {
    const lid = String(leadId).toLowerCase();
    if (!validUuid(lid)) throw new HttpError(422, 'Invalid sales lead ID.');
    const [lead] = await run(dialectSql('SELECT id FROM next_crm_leads WHERE id=?', 'SELECT id FROM next_crm_leads WHERE id=$1'), [lid]);
    if (!lead) throw new HttpError(404, 'Linked sales lead not found.');
    resolvedLeadId = String(lead.id);
  }
  return { projectId: resolvedProjectId, projectTitle: resolvedProjectTitle, leadId: resolvedLeadId };
}

export async function getTaskOverview(owner, run = query) {
  const [counts] = await run(
    dialectSql(
      `
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status IN ('todo','in_progress','review') THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'on_hold' THEN 1 ELSE 0 END) AS on_hold,
      SUM(CASE WHEN status IN ('todo','in_progress','review','on_hold') AND due_date IS NOT NULL AND due_date < UTC_DATE() THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status IN ('todo','in_progress','review','on_hold') AND due_date IS NOT NULL AND due_date >= UTC_DATE() AND due_date <= DATE_ADD(UTC_DATE(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS upcoming
    FROM next_workspace_tasks
    WHERE owner_id = ?
  `,
      `
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status IN ('todo','in_progress','review') THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'on_hold' THEN 1 ELSE 0 END) AS on_hold,
      SUM(CASE WHEN status IN ('todo','in_progress','review','on_hold') AND due_date IS NOT NULL AND due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status IN ('todo','in_progress','review','on_hold') AND due_date IS NOT NULL AND due_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND due_date <= ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date + 7) THEN 1 ELSE 0 END) AS upcoming
    FROM next_workspace_tasks
    WHERE owner_id = $1
  `
    ),
    [owner]
  );

  const [blockedRow] = await run(
    dialectSql(
      `
    SELECT COUNT(DISTINCT t.id) AS blocked
    FROM next_workspace_tasks t
    JOIN next_task_dependencies d ON d.task_id = t.id AND d.owner_id = t.owner_id
    JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id
    WHERE t.owner_id = ? AND t.status <> 'done' AND dep.status <> 'done'
  `,
      `
    SELECT COUNT(DISTINCT t.id) AS blocked
    FROM next_workspace_tasks t
    JOIN next_task_dependencies d ON d.task_id = t.id AND d.owner_id = t.owner_id
    JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id
    WHERE t.owner_id = $1 AND t.status <> 'done' AND dep.status <> 'done'
  `
    ),
    [owner]
  );

  const [activeTimer] = await run(
    dialectSql(
      `
    SELECT e.id, e.task_id, e.started_at, e.notes, t.title AS task_title
    FROM next_task_time_entries e
    JOIN next_workspace_tasks t ON t.id = e.task_id AND t.owner_id = e.owner_id
    WHERE e.owner_id = ? AND e.is_running = 1
    LIMIT 1
  `,
      `
    SELECT e.id, e.task_id, e.started_at, e.notes, t.title AS task_title
    FROM next_task_time_entries e
    JOIN next_workspace_tasks t ON t.id = e.task_id AND t.owner_id = e.owner_id
    WHERE e.owner_id = $1 AND e.is_running IS TRUE
    LIMIT 1
  `
    ),
    [owner]
  );

  return {
    total: Number(counts?.total || 0),
    completed: Number(counts?.completed || 0),
    active: Number(counts?.active || 0),
    on_hold: Number(counts?.on_hold || 0),
    overdue: Number(counts?.overdue || 0),
    upcoming: Number(counts?.upcoming || 0),
    blocked: Number(blockedRow?.blocked || 0),
    active_timer: activeTimer ? {
      id: String(activeTimer.id),
      task_id: String(activeTimer.task_id),
      task_title: activeTimer.task_title,
      started_at: activeTimer.started_at,
      notes: activeTimer.notes || ''
    } : null
  };
}

export async function listTasksV2(owner, url, run = query) {
  const pg = isPg();
  const sp = url.searchParams;
  const view = sp.get('view') || 'list';
  const all = sp.get('all') === 'true' || view === 'kanban' || view === 'calendar';
  const page = Math.min(100000, Math.max(1, Number.parseInt(sp.get('page'), 10) || 1));
  const limit = all ? 500 : Math.min(100, Math.max(1, Number.parseInt(sp.get('limit'), 10) || 50));
  const search = (sp.get('search') || '').trim().slice(0, 255);
  const status = sp.get('status') || '';
  const priority = sp.get('priority') || '';
  const category = (sp.get('category') || '').trim().slice(0, 64);
  const projectId = sp.get('project_id') || '';
  const leadId = sp.get('lead_id') || '';
  const dueFrom = sp.get('due_from') || '';
  const dueTo = sp.get('due_to') || '';
  const overdueOnly = sp.get('overdue_only') === 'true' || sp.get('overdue_only') === '1';
  const blockedOnly = sp.get('blocked_only') === 'true' || sp.get('blocked_only') === '1';
  const sort = sp.get('sort') || 'updated_desc';

  const w = whereBuilder(pg);
  w.add('t.owner_id = ?', p => `t.owner_id = ${p}`, owner);

  if (search) {
    const like = `%${search}%`;
    w.add(
      '(t.title LIKE ? OR t.description LIKE ? OR t.project_name LIKE ? OR t.category LIKE ?)',
      (p1, p2, p3, p4) => `(t.title ILIKE ${p1} OR COALESCE(t.description,'') ILIKE ${p2} OR COALESCE(t.project_name,'') ILIKE ${p3} OR COALESCE(t.category,'') ILIKE ${p4})`,
      like, like, like, like
    );
  }
  if (status && status !== 'all') {
    if (!md03TaskStages.includes(status)) throw new HttpError(422, 'Invalid task status filter.');
    w.add('t.status = ?', p => `t.status = ${p}`, status);
  }
  if (priority && priority !== 'all') {
    if (!md03TaskPriorities.includes(priority)) throw new HttpError(422, 'Invalid task priority filter.');
    w.add('t.priority = ?', p => `t.priority = ${p}`, priority);
  }
  if (category) {
    w.add('t.category = ?', p => `t.category = ${p}`, category);
  }
  if (projectId) {
    if (!validTaskId(projectId)) throw new HttpError(422, 'Invalid project_id filter.');
    w.add('t.project_id = ?', p => `t.project_id = ${p}`, projectId);
  }
  if (leadId) {
    if (!validUuid(leadId)) throw new HttpError(422, 'Invalid lead_id filter.');
    w.add('t.lead_id = ?', p => `t.lead_id = ${p}`, leadId);
  }
  if (dueFrom) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueFrom)) throw new HttpError(422, 'Invalid due_from date.');
    w.add('t.due_date >= ?', p => `t.due_date >= ${p}::date`, dueFrom);
  }
  if (dueTo) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueTo)) throw new HttpError(422, 'Invalid due_to date.');
    w.add('t.due_date <= ?', p => `t.due_date <= ${p}::date`, dueTo);
  }
  if (overdueOnly) {
    w.addRaw(
      "t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < UTC_DATE()",
      "t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date"
    );
  }
  if (blockedOnly) {
    w.addRaw(`EXISTS (SELECT 1 FROM next_task_dependencies d JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id WHERE d.task_id = t.id AND d.owner_id = t.owner_id AND dep.status <> 'done')`);
  }

  const orderMap = {
    due_asc: 'CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC, t.id DESC',
    due_desc: 'CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date DESC, t.id DESC',
    priority_desc: pg ? "CASE t.priority WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC, t.id DESC" : "FIELD(t.priority,'high','normal','low') ASC, t.id DESC",
    updated_desc: 't.updated_at DESC, t.id DESC',
    created_desc: 't.id DESC'
  };
  const orderBy = orderMap[sort] || orderMap.updated_desc;
  const where = w.clauses.join(' AND ');
  const offset = all ? 0 : (page - 1) * limit;
  const doneCond = pg ? 's.is_completed IS TRUE' : 's.is_completed = 1';
  const runningCond = pg ? 'te.is_running IS TRUE' : 'te.is_running = 1';

  const [rows, [countRow]] = await Promise.all([
    run(`
      SELECT
        t.*,
        p.title AS project_title,
        l.title AS lead_title,
        (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id) AS subtask_total,
        (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id AND ${doneCond}) AS subtask_done,
        (SELECT COUNT(*) FROM next_task_dependencies d JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id WHERE d.task_id = t.id AND d.owner_id = t.owner_id AND dep.status <> 'done') AS blocked_by_count,
        (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id) AS tracked_seconds,
        (SELECT te.id FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id AND ${runningCond} LIMIT 1) AS running_timer_id
      FROM next_workspace_tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      LEFT JOIN next_crm_leads l ON l.id = t.lead_id
      WHERE ${where}
      ORDER BY ${orderBy}
      LIMIT ${limit} OFFSET ${offset}
    `, w.values),
    run(`SELECT COUNT(*) AS total FROM next_workspace_tasks t WHERE ${where}`, w.values)
  ]);

  const total = Number(countRow?.total || 0);
  return {
    data: rows.map(formatTaskRow),
    count: total,
    page: all ? 1 : page,
    limit,
    totalPages: all ? 1 : Math.max(1, Math.ceil(total / limit)),
    truncated: all ? total > limit : false
  };
}

export async function getTaskDetail(owner, id, run = query) {
  if (!validTaskId(id)) throw new HttpError(404, 'Task not found.');
  const pg = isPg();
  const doneCond = pg ? 's.is_completed IS TRUE' : 's.is_completed = 1';
  const runningCond = pg ? 'te.is_running IS TRUE' : 'te.is_running = 1';
  const rows = await run(
    dialectSql(
      `
    SELECT
      t.*,
      p.title AS project_title,
      l.title AS lead_title,
      (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id) AS subtask_total,
      (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id AND ${doneCond}) AS subtask_done,
      (SELECT COUNT(*) FROM next_task_dependencies d JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id WHERE d.task_id = t.id AND d.owner_id = t.owner_id AND dep.status <> 'done') AS blocked_by_count,
      (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id) AS tracked_seconds,
      (SELECT te.id FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id AND ${runningCond} LIMIT 1) AS running_timer_id
    FROM next_workspace_tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN next_crm_leads l ON l.id = t.lead_id
    WHERE t.id = ? AND t.owner_id = ?
  `,
      `
    SELECT
      t.*,
      p.title AS project_title,
      l.title AS lead_title,
      (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id) AS subtask_total,
      (SELECT COUNT(*) FROM next_task_subtasks s WHERE s.task_id = t.id AND s.owner_id = t.owner_id AND ${doneCond}) AS subtask_done,
      (SELECT COUNT(*) FROM next_task_dependencies d JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = t.owner_id WHERE d.task_id = t.id AND d.owner_id = t.owner_id AND dep.status <> 'done') AS blocked_by_count,
      (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id) AS tracked_seconds,
      (SELECT te.id FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id AND ${runningCond} LIMIT 1) AS running_timer_id
    FROM next_workspace_tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN next_crm_leads l ON l.id = t.lead_id
    WHERE t.id = $1 AND t.owner_id = $2
  `
    ),
    [id, owner]
  );

  if (!rows.length) throw new HttpError(404, 'Task not found.');

  const [subtasks, dependencies, dependents, timeEntries] = await Promise.all([
    run(dialectSql('SELECT id, task_id, title, is_completed, sort_order, version, created_at, updated_at FROM next_task_subtasks WHERE owner_id = ? AND task_id = ? ORDER BY sort_order ASC, id ASC', 'SELECT id, task_id, title, is_completed, sort_order, version, created_at, updated_at FROM next_task_subtasks WHERE owner_id = $1 AND task_id = $2 ORDER BY sort_order ASC, id ASC'), [owner, id]),
    run(dialectSql(`
      SELECT d.id, d.depends_on_task_id, dep.title, dep.status, dep.priority, dep.due_date
      FROM next_task_dependencies d
      JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = d.owner_id
      WHERE d.owner_id = ? AND d.task_id = ?
      ORDER BY d.id ASC
    `, `
      SELECT d.id, d.depends_on_task_id, dep.title, dep.status, dep.priority, dep.due_date
      FROM next_task_dependencies d
      JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = d.owner_id
      WHERE d.owner_id = $1 AND d.task_id = $2
      ORDER BY d.id ASC
    `), [owner, id]),
    run(dialectSql(`
      SELECT d.id, d.task_id, t2.title, t2.status, t2.priority
      FROM next_task_dependencies d
      JOIN next_workspace_tasks t2 ON t2.id = d.task_id AND t2.owner_id = d.owner_id
      WHERE d.owner_id = ? AND d.depends_on_task_id = ?
      ORDER BY d.id ASC
    `, `
      SELECT d.id, d.task_id, t2.title, t2.status, t2.priority
      FROM next_task_dependencies d
      JOIN next_workspace_tasks t2 ON t2.id = d.task_id AND t2.owner_id = d.owner_id
      WHERE d.owner_id = $1 AND d.depends_on_task_id = $2
      ORDER BY d.id ASC
    `), [owner, id]),
    run(dialectSql('SELECT id, task_id, entry_type, notes, started_at, ended_at, duration_seconds, is_running, created_at FROM next_task_time_entries WHERE owner_id = ? AND task_id = ? ORDER BY id DESC LIMIT 100', 'SELECT id, task_id, entry_type, notes, started_at, ended_at, duration_seconds, is_running, created_at FROM next_task_time_entries WHERE owner_id = $1 AND task_id = $2 ORDER BY id DESC LIMIT 100'), [owner, id])
  ]);

  return {
    data: formatTaskRow(rows[0]),
    subtasks: subtasks.map(s => ({
      id: String(s.id),
      task_id: String(s.task_id),
      title: s.title,
      is_completed: Boolean(s.is_completed),
      sort_order: Number(s.sort_order),
      version: Number(s.version),
      created_at: s.created_at,
      updated_at: s.updated_at
    })),
    dependencies: dependencies.map(d => ({
      id: String(d.id),
      depends_on_task_id: String(d.depends_on_task_id),
      title: d.title,
      status: d.status,
      priority: d.priority,
      due_date: d.due_date ? String(d.due_date).slice(0, 10) : null
    })),
    dependents: dependents.map(d => ({
      id: String(d.id),
      task_id: String(d.task_id),
      title: d.title,
      status: d.status,
      priority: d.priority
    })),
    time_entries: timeEntries.map(te => ({
      id: String(te.id),
      task_id: String(te.task_id),
      entry_type: te.entry_type,
      notes: te.notes || '',
      started_at: te.started_at,
      ended_at: te.ended_at,
      duration_seconds: Number(te.duration_seconds || 0),
      is_running: Boolean(te.is_running),
      created_at: te.created_at
    }))
  };
}

export async function createTaskV2(owner, input, run = query) {
  const pg = isPg();
  const data = md03CreateSchema.parse(input);
  const { projectId, projectTitle, leadId } = await resolveProjectAndLead(run, data.project_id, data.lead_id);
  const resolvedProjectName = data.project_name || projectTitle || '';
  const tags = normalizeTags(data.tags);
  const completedAt = data.status === 'done' ? (pg ? new Date().toISOString() : new Date().toISOString().slice(0, 19).replace('T', ' ')) : null;

  const result = await run(
    dialectSql(
      `
    INSERT INTO next_workspace_tasks (
      owner_id, title, description, project_name, project_id, lead_id,
      category, tags, status, priority, start_date, due_date,
      estimated_minutes, completed_at, recurrence_rule, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `,
      `
    INSERT INTO next_workspace_tasks (
      owner_id, title, description, project_name, project_id, lead_id,
      category, tags, status, priority, start_date, due_date,
      estimated_minutes, completed_at, recurrence_rule, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `
    ),
    [
      owner,
      data.title,
      data.description,
      resolvedProjectName,
      projectId,
      leadId,
      data.category,
      JSON.stringify(tags),
      data.status,
      data.priority,
      data.start_date,
      data.due_date,
      data.estimated_minutes,
      completedAt,
      data.recurrence_rule ? JSON.stringify(data.recurrence_rule) : null
    ]
  );

  return { id: insertedId(result, pg), version: 1 };
}

export async function updateTaskV2(owner, id, input, move = false, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(id)) throw new HttpError(404, 'Task not found.');
  const parsed = (move ? md03MoveSchema : md03UpdateSchema).parse(input);
  const { version, ...patch } = parsed;

  return runTx(async connection => {
    const [existing] = await query(
      dialectSql('SELECT * FROM next_workspace_tasks WHERE id = ? AND owner_id = ? FOR UPDATE', 'SELECT * FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2 FOR UPDATE'),
      [id, owner],
      connection
    );
    if (!existing) throw new HttpError(404, 'Task not found.');
    if (Number(existing.version) !== version) {
      throw new HttpError(409, 'This task changed on another device. Refresh before saving.');
    }

    const nextStatus = patch.status ?? existing.status;
    if (nextStatus === 'done' && existing.status !== 'done') {
      const blockers = await query(
        dialectSql(
          `
        SELECT dep.id, dep.title
        FROM next_task_dependencies d
        JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = d.owner_id
        WHERE d.owner_id = ? AND d.task_id = ? AND dep.status <> 'done'
        LIMIT 1
      `,
          `
        SELECT dep.id, dep.title
        FROM next_task_dependencies d
        JOIN next_workspace_tasks dep ON dep.id = d.depends_on_task_id AND dep.owner_id = d.owner_id
        WHERE d.owner_id = $1 AND d.task_id = $2 AND dep.status <> 'done'
        LIMIT 1
      `
        ),
        [owner, id],
        connection
      );
      if (blockers.length) {
        throw new HttpError(409, `Task is blocked by incomplete dependency "${blockers[0].title}".`);
      }
    }

    const effectiveStart = patch.start_date !== undefined ? patch.start_date : (existing.start_date ? String(existing.start_date).slice(0, 10) : null);
    const effectiveDue = patch.due_date !== undefined ? patch.due_date : (existing.due_date ? String(existing.due_date).slice(0, 10) : null);
    if (effectiveStart && effectiveDue && effectiveDue < effectiveStart) {
      throw new HttpError(422, 'Due date cannot be earlier than start date.');
    }

    let projectPatch = {};
    if (patch.project_id !== undefined || patch.lead_id !== undefined) {
      const targetProjId = patch.project_id !== undefined ? patch.project_id : existing.project_id;
      const targetLeadId = patch.lead_id !== undefined ? patch.lead_id : existing.lead_id;
      const resolved = await resolveProjectAndLead((sql, vals) => query(sql, vals, connection), targetProjId, targetLeadId);
      if (patch.project_id !== undefined) {
        projectPatch.project_id = resolved.projectId;
        if (patch.project_name === undefined) {
          projectPatch.project_name = resolved.projectTitle || '';
        }
      }
      if (patch.lead_id !== undefined) {
        projectPatch.lead_id = resolved.leadId;
      }
    }

    const updates = [];
    const values = [];
    const assign = (col, val, cast = '') => {
      values.push(val);
      updates.push(pg ? `${col} = $${values.length}${cast}` : `${col} = ?`);
    };

    if (patch.title !== undefined) assign('title', patch.title);
    if (patch.description !== undefined) assign('description', patch.description);
    if (patch.project_name !== undefined) assign('project_name', patch.project_name);
    if (projectPatch.project_name !== undefined && patch.project_name === undefined) assign('project_name', projectPatch.project_name);
    if (projectPatch.project_id !== undefined) assign('project_id', projectPatch.project_id);
    if (projectPatch.lead_id !== undefined) assign('lead_id', projectPatch.lead_id);
    if (patch.category !== undefined) assign('category', patch.category);
    if (patch.tags !== undefined) assign('tags', JSON.stringify(normalizeTags(patch.tags)), '::jsonb');
    if (patch.priority !== undefined) assign('priority', patch.priority);
    if (patch.start_date !== undefined) assign('start_date', patch.start_date);
    if (patch.due_date !== undefined) assign('due_date', patch.due_date);
    if (patch.estimated_minutes !== undefined) assign('estimated_minutes', patch.estimated_minutes);
    if (patch.recurrence_rule !== undefined) assign('recurrence_rule', patch.recurrence_rule ? JSON.stringify(patch.recurrence_rule) : null, '::jsonb');

    if (patch.status !== undefined) {
      assign('status', patch.status);
      if (patch.status === 'done' && existing.status !== 'done') {
        updates.push(pg ? 'completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)' : 'completed_at = COALESCE(completed_at, UTC_TIMESTAMP())');
      } else if (patch.status !== 'done' && existing.status === 'done') {
        assign('completed_at', null);
      }
    }

    if (!updates.length) return { ok: true, version };

    const updateSql = pg
      ? `UPDATE next_workspace_tasks SET ${updates.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND owner_id = $${values.length + 2} AND version = $${values.length + 3} RETURNING id`
      : `UPDATE next_workspace_tasks SET ${updates.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND owner_id = ? AND version = ?`;
    const result = await query(updateSql, [...values, id, owner, version], connection);
    if (!affectedCount(result, pg)) throw new HttpError(409, 'Conflict updating task.');
    return { ok: true, version: version + 1 };
  });
}

export async function deleteTaskV2(owner, id, version, runTx = transaction) {
  if (!validTaskId(id)) throw new HttpError(404, 'Task not found.');
  const expectedVersion = z.number().int().positive().parse(version);
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT id, version FROM next_workspace_tasks WHERE id = ? AND owner_id = ? FOR UPDATE', 'SELECT id, version FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2 FOR UPDATE'), [id, owner], connection);
    if (!existing) throw new HttpError(404, 'Task not found.');
    if (Number(existing.version) !== expectedVersion) throw new HttpError(409, 'This task changed on another device.');
    await query(dialectSql('DELETE FROM next_task_subtasks WHERE owner_id = ? AND task_id = ?', 'DELETE FROM next_task_subtasks WHERE owner_id = $1 AND task_id = $2'), [owner, id], connection);
    await query(dialectSql('DELETE FROM next_task_dependencies WHERE owner_id = ? AND (task_id = ? OR depends_on_task_id = ?)', 'DELETE FROM next_task_dependencies WHERE owner_id = $1 AND (task_id = $2 OR depends_on_task_id = $3)'), [owner, id, id], connection);
    await query(dialectSql('DELETE FROM next_task_time_entries WHERE owner_id = ? AND task_id = ?', 'DELETE FROM next_task_time_entries WHERE owner_id = $1 AND task_id = $2'), [owner, id], connection);
    await query(dialectSql('DELETE FROM next_workspace_tasks WHERE id = ? AND owner_id = ? AND version = ?', 'DELETE FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2 AND version = $3'), [id, owner, expectedVersion], connection);
    return { ok: true };
  });
}

export async function addSubtask(owner, taskId, input, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const data = subtaskCreateSchema.parse(input);
  return runTx(async connection => {
    const [task] = await query(dialectSql('SELECT id FROM next_workspace_tasks WHERE id = ? AND owner_id = ? FOR UPDATE', 'SELECT id FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2 FOR UPDATE'), [taskId, owner], connection);
    if (!task) throw new HttpError(404, 'Task not found.');
    const [countRow] = await query(dialectSql('SELECT COUNT(*) AS cnt, COALESCE(MAX(sort_order), -1) AS max_order FROM next_task_subtasks WHERE owner_id = ? AND task_id = ?', 'SELECT COUNT(*) AS cnt, COALESCE(MAX(sort_order), -1) AS max_order FROM next_task_subtasks WHERE owner_id = $1 AND task_id = $2'), [owner, taskId], connection);
    if (Number(countRow.cnt) >= MAX_SUBTASKS_PER_TASK) {
      throw new HttpError(422, `Subtasks are bounded to ${MAX_SUBTASKS_PER_TASK} per task.`);
    }
    const result = await query(
      dialectSql(
        'INSERT INTO next_task_subtasks (owner_id, task_id, title, is_completed, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())',
        'INSERT INTO next_task_subtasks (owner_id, task_id, title, is_completed, sort_order, created_at, updated_at) VALUES ($1, $2, $3, false, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id'
      ),
      [owner, taskId, data.title, Number(countRow.max_order) + 1],
      connection
    );
    return { id: insertedId(result, pg) };
  });
}

export async function updateSubtask(owner, taskId, subtaskId, input, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(taskId) || !validTaskId(subtaskId)) throw new HttpError(404, 'Subtask not found.');
  const { version, ...patch } = subtaskUpdateSchema.parse(input);
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT id, version FROM next_task_subtasks WHERE id = ? AND task_id = ? AND owner_id = ? FOR UPDATE', 'SELECT id, version FROM next_task_subtasks WHERE id = $1 AND task_id = $2 AND owner_id = $3 FOR UPDATE'), [subtaskId, taskId, owner], connection);
    if (!existing) throw new HttpError(404, 'Subtask not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Subtask changed concurrently.');
    const sets = [];
    const values = [];
    const assign = (col, val) => {
      values.push(val);
      sets.push(pg ? `${col} = $${values.length}` : `${col} = ?`);
    };
    if (patch.title !== undefined) assign('title', patch.title);
    if (patch.is_completed !== undefined) assign('is_completed', patch.is_completed ? (pg ? true : 1) : (pg ? false : 0));
    if (patch.sort_order !== undefined) assign('sort_order', patch.sort_order);
    if (!sets.length) return { ok: true, version };
    const sql = pg
      ? `UPDATE next_task_subtasks SET ${sets.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND task_id = $${values.length + 2} AND owner_id = $${values.length + 3} AND version = $${values.length + 4}`
      : `UPDATE next_task_subtasks SET ${sets.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND task_id = ? AND owner_id = ? AND version = ?`;
    await query(sql, [...values, subtaskId, taskId, owner, version], connection);
    return { ok: true, version: version + 1 };
  });
}

export async function deleteSubtask(owner, taskId, subtaskId, run = query) {
  const pg = isPg();
  if (!validTaskId(taskId) || !validTaskId(subtaskId)) throw new HttpError(404, 'Subtask not found.');
  const res = await run(
    dialectSql('DELETE FROM next_task_subtasks WHERE id = ? AND task_id = ? AND owner_id = ?', 'DELETE FROM next_task_subtasks WHERE id = $1 AND task_id = $2 AND owner_id = $3 RETURNING id'),
    [subtaskId, taskId, owner]
  );
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Subtask not found.');
  return { ok: true };
}

export async function addTaskDependency(owner, taskId, input, runTx = transaction) {
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const data = dependencyCreateSchema.parse(input);
  const depId = String(data.depends_on_task_id);
  if (String(taskId) === depId) throw new HttpError(422, 'A task cannot depend on itself.');

  return runTx(async connection => {
    // Disjoint endpoint pairs can still complete the same cycle. Serialize the owner graph.
    await query(dialectSql('SELECT id FROM users WHERE id = ? FOR UPDATE', 'SELECT id FROM users WHERE id = $1 FOR UPDATE'), [owner], connection);
    const owned = await query(dialectSql('SELECT id FROM next_workspace_tasks WHERE owner_id = ? AND id IN (?, ?) FOR UPDATE', 'SELECT id FROM next_workspace_tasks WHERE owner_id = $1 AND id IN ($2, $3) FOR UPDATE'), [owner, taskId, depId], connection);
    if (owned.length < 2) throw new HttpError(404, 'Task or target dependency not found.');

    const allEdges = await query(dialectSql('SELECT task_id, depends_on_task_id FROM next_task_dependencies WHERE owner_id = ?', 'SELECT task_id, depends_on_task_id FROM next_task_dependencies WHERE owner_id = $1'), [owner], connection);
    if (allEdges.some(e => String(e.task_id) === String(taskId) && String(e.depends_on_task_id) === depId)) {
      return { ok: true, duplicate: true };
    }
    if (hasDependencyCycle(allEdges, taskId, depId)) {
      throw new HttpError(409, 'Cannot add dependency: circular dependency cycle detected.');
    }

    await query(
      dialectSql('INSERT INTO next_task_dependencies (owner_id, task_id, depends_on_task_id, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())', 'INSERT INTO next_task_dependencies (owner_id, task_id, depends_on_task_id, created_at) VALUES ($1, $2, $3, CURRENT_TIMESTAMP)'),
      [owner, taskId, depId],
      connection
    );
    return { ok: true, duplicate: false };
  });
}

export async function removeTaskDependency(owner, taskId, depTaskId, run = query) {
  const pg = isPg();
  if (!validTaskId(taskId) || !validTaskId(depTaskId)) throw new HttpError(404, 'Dependency not found.');
  const res = await run(
    dialectSql('DELETE FROM next_task_dependencies WHERE owner_id = ? AND task_id = ? AND depends_on_task_id = ?', 'DELETE FROM next_task_dependencies WHERE owner_id = $1 AND task_id = $2 AND depends_on_task_id = $3 RETURNING id'),
    [owner, taskId, depTaskId]
  );
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Dependency not found.');
  return { ok: true };
}

export async function startTaskTimer(owner, taskId, input = {}, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const data = startTimerSchema.parse(input || {});
  return runTx(async connection => {
    const [task] = await query(dialectSql('SELECT id FROM next_workspace_tasks WHERE id = ? AND owner_id = ?', 'SELECT id FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2'), [taskId, owner], connection);
    if (!task) throw new HttpError(404, 'Task not found.');
    try {
      const result = await query(
        dialectSql(
          `
        INSERT INTO next_task_time_entries (
          owner_id, task_id, entry_type, notes, started_at, ended_at,
          duration_seconds, is_running, active_timer_lock, created_at, updated_at
        ) VALUES (?, ?, 'timer', ?, UTC_TIMESTAMP(), NULL, 0, 1, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `,
          `
        INSERT INTO next_task_time_entries (
          owner_id, task_id, entry_type, notes, started_at, ended_at,
          duration_seconds, is_running, active_timer_lock, created_at, updated_at
        ) VALUES ($1, $2, 'timer', $3, CURRENT_TIMESTAMP, NULL, 0, true, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING id
      `
        ),
        [owner, taskId, data.notes, owner],
        connection
      );
      return { id: insertedId(result, pg), is_running: true };
    } catch (error) {
      if (isDuplicateError(error)) {
        throw new HttpError(409, 'Another timer is already active. Stop the active timer first.');
      }
      throw error;
    }
  });
}

export async function stopTaskTimer(owner, taskId, entryId, runTx = transaction) {
  if (!validTaskId(taskId) || !validTaskId(entryId)) throw new HttpError(404, 'Timer not found.');
  return runTx(async connection => {
    const [entry] = await query(
      dialectSql('SELECT id, started_at FROM next_task_time_entries WHERE id = ? AND task_id = ? AND owner_id = ? AND is_running = 1 FOR UPDATE', 'SELECT id, started_at FROM next_task_time_entries WHERE id = $1 AND task_id = $2 AND owner_id = $3 AND is_running IS TRUE FOR UPDATE'),
      [entryId, taskId, owner],
      connection
    );
    if (!entry) throw new HttpError(404, 'Active timer not found.');
    await query(
      dialectSql(
        `
      UPDATE next_task_time_entries
      SET ended_at = UTC_TIMESTAMP(),
          duration_seconds = GREATEST(1, TIMESTAMPDIFF(SECOND, started_at, UTC_TIMESTAMP())),
          is_running = 0,
          active_timer_lock = NULL,
          updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND is_running = 1
    `,
        `
      UPDATE next_task_time_entries
      SET ended_at = CURRENT_TIMESTAMP,
          duration_seconds = GREATEST(1, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - started_at))::int),
          is_running = false,
          active_timer_lock = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND owner_id = $2 AND is_running IS TRUE
    `
      ),
      [entryId, owner],
      connection
    );
    const [updated] = await query(dialectSql('SELECT duration_seconds, ended_at FROM next_task_time_entries WHERE id = ?', 'SELECT duration_seconds, ended_at FROM next_task_time_entries WHERE id = $1'), [entryId], connection);
    return { ok: true, duration_seconds: Number(updated?.duration_seconds || 1), ended_at: updated?.ended_at };
  });
}

export async function addManualTimeEntry(owner, taskId, input, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const data = manualTimeSchema.parse(input);
  const seconds = data.duration_minutes * 60;
  const startedSql = data.started_at ? toMysqlDateTime(data.started_at, pg) : null;
  return runTx(async connection => {
    const [task] = await query(dialectSql('SELECT id FROM next_workspace_tasks WHERE id = ? AND owner_id = ?', 'SELECT id FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2'), [taskId, owner], connection);
    if (!task) throw new HttpError(404, 'Task not found.');
    const result = await query(
      dialectSql(
        `
      INSERT INTO next_task_time_entries (
        owner_id, task_id, entry_type, notes, started_at, ended_at,
        duration_seconds, is_running, active_timer_lock, created_at, updated_at
      ) VALUES (
        ?, ?, 'manual', ?, COALESCE(?, UTC_TIMESTAMP()),
        DATE_ADD(COALESCE(?, UTC_TIMESTAMP()), INTERVAL ? SECOND),
        ?, 0, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )
    `,
        `
      INSERT INTO next_task_time_entries (
        owner_id, task_id, entry_type, notes, started_at, ended_at,
        duration_seconds, is_running, active_timer_lock, created_at, updated_at
      ) VALUES (
        $1, $2, 'manual', $3, COALESCE($4::timestamptz, CURRENT_TIMESTAMP),
        COALESCE($5::timestamptz, CURRENT_TIMESTAMP) + make_interval(secs => $6::int),
        $7, false, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      ) RETURNING id
    `
      ),
      [owner, taskId, data.notes, startedSql, startedSql, seconds, seconds],
      connection
    );
    return { id: insertedId(result, pg), duration_seconds: seconds };
  });
}

export async function deleteTimeEntry(owner, taskId, entryId, run = query) {
  const pg = isPg();
  if (!validTaskId(taskId) || !validTaskId(entryId)) throw new HttpError(404, 'Time entry not found.');
  const res = await run(
    dialectSql('DELETE FROM next_task_time_entries WHERE id = ? AND task_id = ? AND owner_id = ? AND is_running = 0', 'DELETE FROM next_task_time_entries WHERE id = $1 AND task_id = $2 AND owner_id = $3 AND is_running IS FALSE RETURNING id'),
    [entryId, taskId, owner]
  );
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Completed time entry not found.');
  return { ok: true };
}

export async function generateRecurrenceOccurrence(owner, taskId, input = {}, runTx = transaction) {
  const pg = isPg();
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const opts = z.object({ due_date: z.iso.date().optional() }).strict().parse(input || {});
  return runTx(async connection => {
    const [parent] = await query(dialectSql('SELECT * FROM next_workspace_tasks WHERE id = ? AND owner_id = ? FOR UPDATE', 'SELECT * FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2 FOR UPDATE'), [taskId, owner], connection);
    if (!parent) throw new HttpError(404, 'Task not found.');
    const rule = parseJsonColumn(parent.recurrence_rule, null);
    if (!rule) throw new HttpError(422, 'This task does not have a recurrence rule configured.');

    const rootId = parent.recurrence_parent_id ? String(parent.recurrence_parent_id) : String(parent.id);
    let nextDueDate = opts.due_date || null;
    if (!nextDueDate) {
      const [latestSibling] = await query(
        dialectSql('SELECT due_date FROM next_workspace_tasks WHERE owner_id = ? AND (id = ? OR recurrence_parent_id = ?) AND due_date IS NOT NULL ORDER BY due_date DESC LIMIT 1', 'SELECT due_date FROM next_workspace_tasks WHERE owner_id = $1 AND (id = $2 OR recurrence_parent_id = $3) AND due_date IS NOT NULL ORDER BY due_date DESC LIMIT 1'),
        [owner, rootId, rootId],
        connection
      );
      const anchorDate = latestSibling?.due_date ? String(latestSibling.due_date).slice(0, 10) : (parent.due_date ? String(parent.due_date).slice(0, 10) : null);
      nextDueDate = computeNextOccurrenceDate(anchorDate, rule);
    }

    if (rule.end_date && nextDueDate > rule.end_date) {
      throw new HttpError(422, `Next occurrence (${nextDueDate}) exceeds recurrence end date (${rule.end_date}).`);
    }

    const recurrenceKey = `${rootId}:${nextDueDate}`;
    const tags = parseJsonColumn(parent.tags, []);
    try {
      const insertResult = await query(
        dialectSql(
          `
        INSERT INTO next_workspace_tasks (
          owner_id, title, description, project_name, project_id, lead_id,
          category, tags, status, priority, start_date, due_date,
          estimated_minutes, completed_at, recurrence_rule, recurrence_parent_id,
          recurrence_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, NULL, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `,
          `
        INSERT INTO next_workspace_tasks (
          owner_id, title, description, project_name, project_id, lead_id,
          category, tags, status, priority, start_date, due_date,
          estimated_minutes, completed_at, recurrence_rule, recurrence_parent_id,
          recurrence_key, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'todo', $9, $10, $11, $12, NULL, $13::jsonb, $14, $15, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (recurrence_key) DO NOTHING
        RETURNING id
      `
        ),
        [
          owner,
          parent.title,
          parent.description || '',
          parent.project_name || '',
          parent.project_id || null,
          parent.lead_id || null,
          parent.category || '',
          JSON.stringify(tags),
          parent.priority,
          nextDueDate,
          nextDueDate,
          parent.estimated_minutes || null,
          JSON.stringify(rule),
          rootId,
          recurrenceKey
        ],
        connection
      );
      if (pg && !insertResult.length) {
        const [existing] = await query('SELECT id, due_date FROM next_workspace_tasks WHERE recurrence_key = $1', [recurrenceKey], connection);
        return { id: existing ? String(existing.id) : null, due_date: nextDueDate, recurrence_key: recurrenceKey, duplicate: true };
      }
      return { id: insertedId(insertResult, pg), due_date: nextDueDate, recurrence_key: recurrenceKey, duplicate: false };
    } catch (error) {
      if (isDuplicateError(error)) {
        const [existing] = await query(dialectSql('SELECT id, due_date FROM next_workspace_tasks WHERE recurrence_key = ?', 'SELECT id, due_date FROM next_workspace_tasks WHERE recurrence_key = $1'), [recurrenceKey], connection);
        return { id: existing ? String(existing.id) : null, due_date: nextDueDate, recurrence_key: recurrenceKey, duplicate: true };
      }
      throw error;
    }
  });
}

export async function searchLinkTargets(owner, search = '', run = query) {
  const trimmed = search.trim();
  const like = `%${trimmed.slice(0, 100)}%`;
  const [projects, leads, tasks] = await Promise.all([
    run(dialectSql('SELECT id, title, category, is_featured FROM projects WHERE (? = "" OR title LIKE ? OR category LIKE ?) ORDER BY `order` ASC, id DESC LIMIT 25', 'SELECT id, title, category, is_featured FROM projects WHERE ($1::text = \'\' OR title ILIKE $2 OR category ILIKE $3) ORDER BY "order" ASC, id DESC LIMIT 25'), [trimmed, like, like]),
    run(dialectSql('SELECT id, title, stage, priority FROM next_crm_leads WHERE (? = "" OR title LIKE ? OR category LIKE ?) ORDER BY updated_at DESC LIMIT 25', 'SELECT id, title, stage, priority FROM next_crm_leads WHERE ($1::text = \'\' OR title ILIKE $2 OR COALESCE(category,\'\') ILIKE $3) ORDER BY updated_at DESC LIMIT 25'), [trimmed, like, like]),
    run(dialectSql('SELECT id, title, status, priority, due_date FROM next_workspace_tasks WHERE owner_id = ? AND (? = "" OR title LIKE ?) ORDER BY updated_at DESC LIMIT 25', 'SELECT id, title, status, priority, due_date FROM next_workspace_tasks WHERE owner_id = $1 AND ($2::text = \'\' OR title ILIKE $3) ORDER BY updated_at DESC LIMIT 25'), [owner, trimmed, like])
  ]);
  return {
    projects: projects.map(p => ({ id: String(p.id), title: p.title, category: p.category, is_featured: Boolean(p.is_featured) })),
    leads: leads.map(l => ({ id: String(l.id), title: l.title, stage: l.stage, priority: l.priority })),
    tasks: tasks.map(t => ({ id: String(t.id), title: t.title, status: t.status, priority: t.priority, due_date: t.due_date ? String(t.due_date).slice(0, 10) : null }))
  };
}

export async function getTaskAnalytics(owner, days = 30, run = query) {
  const windowDays = Math.min(365, Math.max(7, Number(days) || 30));
  const [statusDist, priorityDist, categoryDist, completionTrend, timeSummary, workload] = await Promise.all([
    run(dialectSql('SELECT status, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = ? GROUP BY status', 'SELECT status, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = $1 GROUP BY status'), [owner]),
    run(dialectSql('SELECT priority, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = ? GROUP BY priority', 'SELECT priority, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = $1 GROUP BY priority'), [owner]),
    run(dialectSql("SELECT COALESCE(NULLIF(category, ''), 'Uncategorized') AS category, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = ? GROUP BY COALESCE(NULLIF(category, ''), 'Uncategorized') ORDER BY count DESC LIMIT 12", "SELECT COALESCE(NULLIF(category, ''), 'Uncategorized') AS category, COUNT(*) AS count FROM next_workspace_tasks WHERE owner_id = $1 GROUP BY COALESCE(NULLIF(category, ''), 'Uncategorized') ORDER BY count DESC LIMIT 12"), [owner]),
    run(dialectSql(`
      SELECT DATE(completed_at) AS day, COUNT(*) AS count
      FROM next_workspace_tasks
      WHERE owner_id = ? AND completed_at IS NOT NULL AND completed_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
      GROUP BY DATE(completed_at)
      ORDER BY day ASC
    `, `
      SELECT (completed_at AT TIME ZONE 'UTC')::date AS day, COUNT(*) AS count
      FROM next_workspace_tasks
      WHERE owner_id = $1 AND completed_at IS NOT NULL AND completed_at >= CURRENT_TIMESTAMP - make_interval(days => $2::int)
      GROUP BY (completed_at AT TIME ZONE 'UTC')::date
      ORDER BY day ASC
    `), [owner, windowDays]),
    run(dialectSql(`
      SELECT
        COALESCE((SELECT SUM(duration_seconds) FROM next_task_time_entries WHERE owner_id = ?), 0) AS total_tracked_seconds,
        COALESCE((SELECT SUM(estimated_minutes) FROM next_workspace_tasks WHERE owner_id = ? AND estimated_minutes IS NOT NULL), 0) AS total_estimated_minutes,
        (SELECT COUNT(*) FROM next_task_time_entries WHERE owner_id = ?) AS entry_count
    `, `
      SELECT
        COALESCE((SELECT SUM(duration_seconds) FROM next_task_time_entries WHERE owner_id = $1), 0) AS total_tracked_seconds,
        COALESCE((SELECT SUM(estimated_minutes) FROM next_workspace_tasks WHERE owner_id = $2 AND estimated_minutes IS NOT NULL), 0) AS total_estimated_minutes,
        (SELECT COUNT(*) FROM next_task_time_entries WHERE owner_id = $3) AS entry_count
    `), [owner, owner, owner]),
    run(dialectSql(`
      SELECT
        SUM(CASE WHEN status <> 'done' AND due_date IS NOT NULL AND due_date < UTC_DATE() THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN status <> 'done' AND due_date IS NOT NULL AND due_date BETWEEN UTC_DATE() AND DATE_ADD(UTC_DATE(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS due_next_7d,
        SUM(CASE WHEN status <> 'done' AND due_date IS NULL THEN 1 ELSE 0 END) AS unscheduled
      FROM next_workspace_tasks
      WHERE owner_id = ?
    `, `
      SELECT
        SUM(CASE WHEN status <> 'done' AND due_date IS NOT NULL AND due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN status <> 'done' AND due_date IS NOT NULL AND due_date BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date + 7) THEN 1 ELSE 0 END) AS due_next_7d,
        SUM(CASE WHEN status <> 'done' AND due_date IS NULL THEN 1 ELSE 0 END) AS unscheduled
      FROM next_workspace_tasks
      WHERE owner_id = $1
    `), [owner])
  ]);

  const topTrackedTasks = await run(dialectSql(`
    SELECT t.id, t.title, t.status, t.estimated_minutes, COALESCE(SUM(te.duration_seconds), 0) AS tracked_seconds
    FROM next_workspace_tasks t
    JOIN next_task_time_entries te ON te.task_id = t.id AND te.owner_id = t.owner_id
    WHERE t.owner_id = ?
    GROUP BY t.id, t.title, t.status, t.estimated_minutes
    ORDER BY tracked_seconds DESC
    LIMIT 8
  `, `
    SELECT t.id, t.title, t.status, t.estimated_minutes, COALESCE(SUM(te.duration_seconds), 0) AS tracked_seconds
    FROM next_workspace_tasks t
    JOIN next_task_time_entries te ON te.task_id = t.id AND te.owner_id = t.owner_id
    WHERE t.owner_id = $1
    GROUP BY t.id, t.title, t.status, t.estimated_minutes
    ORDER BY tracked_seconds DESC
    LIMIT 8
  `), [owner]);

  return {
    window_days: windowDays,
    by_status: statusDist.map(r => ({ status: r.status, count: Number(r.count) })),
    by_priority: priorityDist.map(r => ({ priority: r.priority, count: Number(r.count) })),
    by_category: categoryDist.map(r => ({ category: r.category, count: Number(r.count) })),
    completion_trend: completionTrend.map(r => ({ day: String(r.day).slice(0, 10), count: Number(r.count) })),
    time_summary: {
      total_tracked_seconds: Number(timeSummary?.[0]?.total_tracked_seconds || 0),
      total_estimated_minutes: Number(timeSummary?.[0]?.total_estimated_minutes || 0),
      entry_count: Number(timeSummary?.[0]?.entry_count || 0)
    },
    workload: {
      overdue: Number(workload?.[0]?.overdue || 0),
      due_next_7d: Number(workload?.[0]?.due_next_7d || 0),
      unscheduled: Number(workload?.[0]?.unscheduled || 0)
    },
    top_tracked_tasks: topTrackedTasks.map(r => ({
      id: String(r.id),
      title: r.title,
      status: r.status,
      estimated_minutes: r.estimated_minutes !== null ? Number(r.estimated_minutes) : null,
      tracked_seconds: Number(r.tracked_seconds || 0)
    }))
  };
}

export async function getTaskRemindersSummary(owner, run = query, env = process.env) {
  const [overdue, dueSoon, notifStatus, recentNotices] = await Promise.all([
    run(dialectSql("SELECT id, title, priority, status, due_date FROM next_workspace_tasks WHERE owner_id = ? AND status <> 'done' AND due_date IS NOT NULL AND due_date < UTC_DATE() ORDER BY due_date ASC LIMIT 25", "SELECT id, title, priority, status, due_date FROM next_workspace_tasks WHERE owner_id = $1 AND status <> 'done' AND due_date IS NOT NULL AND due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date ORDER BY due_date ASC LIMIT 25", env), [owner]),
    run(dialectSql("SELECT id, title, priority, status, due_date FROM next_workspace_tasks WHERE owner_id = ? AND status <> 'done' AND due_date IS NOT NULL AND due_date BETWEEN UTC_DATE() AND DATE_ADD(UTC_DATE(), INTERVAL 2 DAY) ORDER BY due_date ASC LIMIT 25", "SELECT id, title, priority, status, due_date FROM next_workspace_tasks WHERE owner_id = $1 AND status <> 'done' AND due_date IS NOT NULL AND due_date BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date + 2) ORDER BY due_date ASC LIMIT 25", env), [owner]),
    crmNotificationStatus(run, env),
    run("SELECT id, code, correlation_id, created_at FROM next_system_notifications WHERE code = 'TASK_DUE_REMINDER' ORDER BY id DESC LIMIT 15")
  ]);

  return {
    auto_scheduler_enabled: false,
    real_delivery_enabled: notifStatus.delivery_enabled,
    overdue: overdue.map(r => ({ id: String(r.id), title: r.title, priority: r.priority, status: r.status, due_date: String(r.due_date).slice(0, 10) })),
    due_soon: dueSoon.map(r => ({ id: String(r.id), title: r.title, priority: r.priority, status: r.status, due_date: String(r.due_date).slice(0, 10) })),
    recent_notices: recentNotices.map(n => ({ id: String(n.id), code: n.code, correlation_id: n.correlation_id, created_at: n.created_at }))
  };
}

export async function recordTaskReminderNotice(owner, taskId, run = query, env = process.env) {
  const pg = isPg(env);
  if (!validTaskId(taskId)) throw new HttpError(404, 'Task not found.');
  const [task] = await run(dialectSql('SELECT id, title, due_date, status FROM next_workspace_tasks WHERE id = ? AND owner_id = ?', 'SELECT id, title, due_date, status FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2', env), [taskId, owner]);
  if (!task) throw new HttpError(404, 'Task not found.');
  const dueStr = task.due_date ? String(task.due_date).slice(0, 10) : 'undated';
  const correlationId = deterministicUuid(`task-reminder:${owner}:${task.id}:${dueStr}`);
  const res = await run(
    dialectSql(
      "INSERT IGNORE INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('TASK_DUE_REMINDER', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
      "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('TASK_DUE_REMINDER', $1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id",
      env
    ),
    [correlationId]
  );
  const changed = affectedCount(res, pg);
  return {
    recorded: changed > 0,
    duplicate: changed === 0,
    dry_run: true,
    real_delivery_enabled: env.MAIL_DELIVERY_ENABLED === '1',
    correlation_id: correlationId,
    subject: `Task Reminder: ${task.title}`,
    due_date: dueStr
  };
}

export async function listSavedFilters(owner, run = query) {
  const rows = await run(dialectSql('SELECT id, name, filters, created_at, updated_at FROM next_task_saved_filters WHERE owner_id = ? ORDER BY id DESC LIMIT 30', 'SELECT id, name, filters, created_at, updated_at FROM next_task_saved_filters WHERE owner_id = $1 ORDER BY id DESC LIMIT 30'), [owner]);
  return rows.map(r => ({
    id: String(r.id),
    name: r.name,
    filters: parseJsonColumn(r.filters, {}),
    created_at: r.created_at
  }));
}

export async function saveTaskFilter(owner, input, run = query) {
  const pg = isPg();
  const data = savedFilterSchema.parse(input);
  const res = await run(
    dialectSql(
      'INSERT INTO next_task_saved_filters (owner_id, name, filters, created_at, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())',
      'INSERT INTO next_task_saved_filters (owner_id, name, filters, created_at, updated_at) VALUES ($1, $2, $3::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id'
    ),
    [owner, data.name, JSON.stringify(data.filters)]
  );
  return { id: insertedId(res, pg), name: data.name, filters: data.filters };
}

export async function deleteSavedFilter(owner, filterId, run = query) {
  const pg = isPg();
  if (!validTaskId(filterId)) throw new HttpError(404, 'Saved filter not found.');
  const res = await run(dialectSql('DELETE FROM next_task_saved_filters WHERE id = ? AND owner_id = ?', 'DELETE FROM next_task_saved_filters WHERE id = $1 AND owner_id = $2 RETURNING id'), [filterId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Saved filter not found.');
  return { ok: true };
}
