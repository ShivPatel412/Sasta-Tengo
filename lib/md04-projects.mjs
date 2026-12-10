import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isDuplicateError, isPg, whereBuilder } from './dialect-sql.mjs';

export const lifecycleStates = ['planning', 'active', 'testing', 'on_hold', 'completed', 'archived'];
export const readinessStates = ['private_draft', 'review_ready', 'approved_manual', 'held'];
export const phaseStatuses = ['planned', 'in_progress', 'completed'];
export const milestoneStatuses = ['open', 'achieved', 'blocked'];
export const workspacePriorities = ['low', 'normal', 'high'];

export const validId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const safeHttpUrl = z.string().trim().max(2048).refine(
  val => val === '' || /^https?:\/\/[^\s]+$/i.test(val),
  'Only http:// or https:// URLs are allowed.'
);

const resourceLinkSchema = z.object({
  label: z.string().trim().min(1).max(80),
  url: z.string().trim().min(1).max(2048).refine(v => /^https?:\/\/[^\s]+$/i.test(v), 'Only http:// or https:// URLs are allowed.')
}).strict();

const techSchema = z.string().trim().min(1).max(40);

export const workspaceCreateSchema = z.object({
  project_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(10000).default(''),
  goals: z.string().trim().max(10000).default(''),
  category: z.string().trim().max(80).default(''),
  priority: z.enum(workspacePriorities).default('normal'),
  lifecycle_state: z.enum(lifecycleStates).default('planning'),
  readiness_state: z.enum(readinessStates).default('private_draft'),
  repository_url: safeHttpUrl.default(''),
  technologies: z.array(techSchema).max(24).default([]),
  internal_notes: z.string().trim().max(10000).default(''),
  docs_markdown: z.string().trim().max(30000).default(''),
  resource_links: z.array(resourceLinkSchema).max(20).default([])
}).strict();

export const workspaceUpdateSchema = workspaceCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

export const phaseCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(5000).default(''),
  status: z.enum(phaseStatuses).default('planned'),
  sort_order: z.number().int().min(0).max(1000).optional()
}).strict();

export const phaseUpdateSchema = phaseCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

export const milestoneCreateSchema = z.object({
  phase_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  title: z.string().trim().min(1).max(255),
  acceptance_criteria: z.string().trim().max(5000).default(''),
  due_date: z.iso.date().nullable().default(null),
  status: z.enum(milestoneStatuses).default('open')
}).strict();

export const milestoneUpdateSchema = milestoneCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

export const taskLinkSchema = z.object({
  task_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]),
  phase_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  milestone_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional()
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

export function extractGithubSlug(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (!/^([a-z0-9-]+\.)?github\.com$/i.test(u.hostname)) return '';
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').split('/');
    if (parts.length >= 2 && parts[0] && parts[1]) return `${parts[0]}/${parts[1]}`.toLowerCase();
  } catch { /* ignore */ }
  return '';
}

async function recordEvent(connection, owner, workspaceId, eventType, summary, metadata = null) {
  await query(
    dialectSql(
      'INSERT INTO next_project_events (owner_id, workspace_id, event_type, summary, metadata, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
      'INSERT INTO next_project_events (owner_id, workspace_id, event_type, summary, metadata, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)'
    ),
    [owner, workspaceId, eventType, summary.slice(0, 500), metadata ? JSON.stringify(metadata) : null],
    connection
  );
}

function formatWorkspace(row) {
  const gallery = parseJson(row.pub_gallery, []);
  const tech = parseJson(row.technologies, []);
  const links = parseJson(row.resource_links, []);
  return {
    id: String(row.id),
    project_id: row.project_id ? String(row.project_id) : null,
    is_published_portfolio: Boolean(row.project_id),
    title: row.title,
    description: row.description || '',
    goals: row.goals || '',
    category: row.category || '',
    priority: row.priority,
    lifecycle_state: row.lifecycle_state,
    readiness_state: row.readiness_state,
    repository_url: row.repository_url || '',
    technologies: Array.isArray(tech) ? tech : [],
    internal_notes: row.internal_notes || '',
    docs_markdown: row.docs_markdown || '',
    resource_links: Array.isArray(links) ? links : [],
    public_record: row.project_id ? {
      id: String(row.project_id),
      title: row.pub_title || row.title,
      category: row.pub_category || '',
      is_featured: Boolean(row.pub_featured),
      poster: row.pub_poster || null,
      image: row.pub_image || null,
      gallery: Array.isArray(gallery) ? gallery : [],
      live_url: row.pub_live_url || null,
      github_url: row.pub_github_url || null,
      cover_preserved: Boolean(row.pub_poster || row.pub_image)
    } : null,
    phase_total: Number(row.phase_total || 0),
    phase_done: Number(row.phase_done || 0),
    milestone_total: Number(row.milestone_total || 0),
    milestone_achieved: Number(row.milestone_achieved || 0),
    task_total: Number(row.task_total || 0),
    task_done: Number(row.task_done || 0),
    tracked_seconds: Number(row.tracked_seconds || 0),
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export async function getProjectOverview(owner, run = query, env = process.env) {
  const [[pubCounts], [wsCounts], [msCounts], [draftCounts], recentEvents] = await Promise.all([
    run(dialectSql('SELECT COUNT(*) AS total, SUM(CASE WHEN is_featured=1 THEN 1 ELSE 0 END) AS featured FROM projects', 'SELECT COUNT(*) AS total, SUM(CASE WHEN is_featured IS TRUE THEN 1 ELSE 0 END) AS featured FROM projects', env)),
    run(dialectSql(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN project_id IS NOT NULL THEN 1 ELSE 0 END) AS linked_portfolio,
        SUM(CASE WHEN project_id IS NULL THEN 1 ELSE 0 END) AS private_only,
        SUM(CASE WHEN lifecycle_state='planning' THEN 1 ELSE 0 END) AS planning,
        SUM(CASE WHEN lifecycle_state='active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN lifecycle_state='testing' THEN 1 ELSE 0 END) AS testing,
        SUM(CASE WHEN lifecycle_state='on_hold' THEN 1 ELSE 0 END) AS on_hold,
        SUM(CASE WHEN lifecycle_state='completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN lifecycle_state='archived' THEN 1 ELSE 0 END) AS archived
      FROM next_project_workspaces WHERE owner_id = ?
    `, `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN project_id IS NOT NULL THEN 1 ELSE 0 END) AS linked_portfolio,
        SUM(CASE WHEN project_id IS NULL THEN 1 ELSE 0 END) AS private_only,
        SUM(CASE WHEN lifecycle_state='planning' THEN 1 ELSE 0 END) AS planning,
        SUM(CASE WHEN lifecycle_state='active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN lifecycle_state='testing' THEN 1 ELSE 0 END) AS testing,
        SUM(CASE WHEN lifecycle_state='on_hold' THEN 1 ELSE 0 END) AS on_hold,
        SUM(CASE WHEN lifecycle_state='completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN lifecycle_state='archived' THEN 1 ELSE 0 END) AS archived
      FROM next_project_workspaces WHERE owner_id = $1
    `, env), [owner]),
    run(dialectSql(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS open_count,
        SUM(CASE WHEN status='achieved' THEN 1 ELSE 0 END) AS achieved,
        SUM(CASE WHEN status='blocked' THEN 1 ELSE 0 END) AS blocked
      FROM next_project_milestones WHERE owner_id = ?
    `, `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS open_count,
        SUM(CASE WHEN status='achieved' THEN 1 ELSE 0 END) AS achieved,
        SUM(CASE WHEN status='blocked' THEN 1 ELSE 0 END) AS blocked
      FROM next_project_milestones WHERE owner_id = $1
    `, env), [owner]),
    run("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('new','pending') THEN 1 ELSE 0 END) AS pending FROM project_automation_drafts"),
    run(dialectSql(`
      SELECT e.id, e.workspace_id, e.event_type, e.summary, e.created_at, w.title AS workspace_title
      FROM next_project_events e
      JOIN next_project_workspaces w ON w.id = e.workspace_id AND w.owner_id = e.owner_id
      WHERE e.owner_id = ?
      ORDER BY e.id DESC LIMIT 12
    `, `
      SELECT e.id, e.workspace_id, e.event_type, e.summary, e.created_at, w.title AS workspace_title
      FROM next_project_events e
      JOIN next_project_workspaces w ON w.id = e.workspace_id AND w.owner_id = e.owner_id
      WHERE e.owner_id = $1
      ORDER BY e.id DESC LIMIT 12
    `, env), [owner])
  ]);

  return {
    auto_publish_enabled: env.PROJECT_AUTOMATION_AUTO_PUBLISH === '1',
    published_portfolio: {
      total: Number(pubCounts?.total || 0),
      featured: Number(pubCounts?.featured || 0)
    },
    private_workspaces: {
      total: Number(wsCounts?.total || 0),
      linked_portfolio: Number(wsCounts?.linked_portfolio || 0),
      private_only: Number(wsCounts?.private_only || 0),
      planning: Number(wsCounts?.planning || 0),
      active: Number(wsCounts?.active || 0),
      testing: Number(wsCounts?.testing || 0),
      on_hold: Number(wsCounts?.on_hold || 0),
      completed: Number(wsCounts?.completed || 0),
      archived: Number(wsCounts?.archived || 0)
    },
    milestones: {
      total: Number(msCounts?.total || 0),
      open: Number(msCounts?.open_count || 0),
      achieved: Number(msCounts?.achieved || 0),
      blocked: Number(msCounts?.blocked || 0)
    },
    github_drafts: {
      total: Number(draftCounts?.total || 0),
      pending: Number(draftCounts?.pending || 0)
    },
    recent_events: recentEvents.map(r => ({
      id: String(r.id),
      workspace_id: String(r.workspace_id),
      workspace_title: r.workspace_title,
      event_type: r.event_type,
      summary: r.summary,
      created_at: r.created_at
    }))
  };
}

export async function listProjectWorkspaces(owner, url, run = query) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const lifecycle = sp.get('lifecycle') || '';
  const priority = sp.get('priority') || '';
  const scope = sp.get('scope') || 'all';

  const w = whereBuilder(pg);
  w.add('w.owner_id = ?', p => `w.owner_id = ${p}`, owner);
  if (search) {
    const like = `%${search}%`;
    w.add(
      '(w.title LIKE ? OR w.description LIKE ? OR w.category LIKE ? OR w.repository_url LIKE ?)',
      (p1, p2, p3, p4) => `(w.title ILIKE ${p1} OR COALESCE(w.description,'') ILIKE ${p2} OR COALESCE(w.category,'') ILIKE ${p3} OR COALESCE(w.repository_url,'') ILIKE ${p4})`,
      like, like, like, like
    );
  }
  if (lifecycle && lifecycle !== 'all') {
    if (!lifecycleStates.includes(lifecycle)) throw new HttpError(422, 'Invalid lifecycle filter.');
    w.add('w.lifecycle_state = ?', p => `w.lifecycle_state = ${p}`, lifecycle);
  }
  if (priority && priority !== 'all') {
    if (!workspacePriorities.includes(priority)) throw new HttpError(422, 'Invalid priority filter.');
    w.add('w.priority = ?', p => `w.priority = ${p}`, priority);
  }
  if (scope === 'published') w.addRaw('w.project_id IS NOT NULL');
  else if (scope === 'private') w.addRaw('w.project_id IS NULL');

  const where = w.clauses.join(' AND ');
  const [rows, publicProjects, unlinkedTasks] = await Promise.all([
    run(`
      SELECT
        w.*,
        p.title AS pub_title, p.category AS pub_category, p.is_featured AS pub_featured,
        p.poster AS pub_poster, p.image AS pub_image, p.gallery AS pub_gallery,
        p.live_url AS pub_live_url, p.github_url AS pub_github_url,
        (SELECT COUNT(*) FROM next_project_phases ph WHERE ph.workspace_id = w.id AND ph.owner_id = w.owner_id) AS phase_total,
        (SELECT COUNT(*) FROM next_project_phases ph WHERE ph.workspace_id = w.id AND ph.owner_id = w.owner_id AND ph.status='completed') AS phase_done,
        (SELECT COUNT(*) FROM next_project_milestones ms WHERE ms.workspace_id = w.id AND ms.owner_id = w.owner_id) AS milestone_total,
        (SELECT COUNT(*) FROM next_project_milestones ms WHERE ms.workspace_id = w.id AND ms.owner_id = w.owner_id AND ms.status='achieved') AS milestone_achieved,
        (SELECT COUNT(*) FROM next_workspace_tasks t WHERE t.owner_id = w.owner_id AND (t.workspace_id = w.id OR (w.project_id IS NOT NULL AND t.project_id = w.project_id))) AS task_total,
        (SELECT COUNT(*) FROM next_workspace_tasks t WHERE t.owner_id = w.owner_id AND (t.workspace_id = w.id OR (w.project_id IS NOT NULL AND t.project_id = w.project_id)) AND t.status='done') AS task_done,
        (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te JOIN next_workspace_tasks t ON t.id = te.task_id AND t.owner_id = te.owner_id WHERE te.owner_id = w.owner_id AND (t.workspace_id = w.id OR (w.project_id IS NOT NULL AND t.project_id = w.project_id))) AS tracked_seconds
      FROM next_project_workspaces w
      LEFT JOIN projects p ON p.id = w.project_id
      WHERE ${where}
      ORDER BY w.updated_at DESC, w.id DESC
      LIMIT 200
    `, w.values),
    run(dialectSql('SELECT id, title, category, is_featured, github_url, live_url, poster, image FROM projects ORDER BY `order` ASC, id DESC LIMIT 100', 'SELECT id, title, category, is_featured, github_url, live_url, poster, image FROM projects ORDER BY "order" ASC, id DESC LIMIT 100')),
    run(dialectSql('SELECT id, title, status, priority, due_date, workspace_id, project_id FROM next_workspace_tasks WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100', 'SELECT id, title, status, priority, due_date, workspace_id, project_id FROM next_workspace_tasks WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 100'), [owner])
  ]);

  return {
    data: rows.map(formatWorkspace),
    public_projects: publicProjects.map(p => ({
      id: String(p.id),
      title: p.title,
      category: p.category,
      is_featured: Boolean(p.is_featured),
      github_url: p.github_url || '',
      live_url: p.live_url || '',
      cover_present: Boolean(p.poster || p.image)
    })),
    available_tasks: unlinkedTasks.map(t => ({
      id: String(t.id),
      title: t.title,
      status: t.status,
      priority: t.priority,
      workspace_id: t.workspace_id ? String(t.workspace_id) : null
    }))
  };
}

export async function getProjectWorkspaceDetail(owner, id, run = query) {
  if (!validId(id)) throw new HttpError(404, 'Project workspace not found.');
  const rows = await run(dialectSql(`
    SELECT
      w.*,
      p.title AS pub_title, p.category AS pub_category, p.is_featured AS pub_featured,
      p.poster AS pub_poster, p.image AS pub_image, p.gallery AS pub_gallery,
      p.live_url AS pub_live_url, p.github_url AS pub_github_url
    FROM next_project_workspaces w
    LEFT JOIN projects p ON p.id = w.project_id
    WHERE w.id = ? AND w.owner_id = ?
  `, `
    SELECT
      w.*,
      p.title AS pub_title, p.category AS pub_category, p.is_featured AS pub_featured,
      p.poster AS pub_poster, p.image AS pub_image, p.gallery AS pub_gallery,
      p.live_url AS pub_live_url, p.github_url AS pub_github_url
    FROM next_project_workspaces w
    LEFT JOIN projects p ON p.id = w.project_id
    WHERE w.id = $1 AND w.owner_id = $2
  `), [id, owner]);

  if (!rows.length) throw new HttpError(404, 'Project workspace not found.');
  const ws = formatWorkspace(rows[0]);
  const slug = extractGithubSlug(ws.repository_url || ws.public_record?.github_url || '');

  const [phases, milestones, tasks, events, drafts] = await Promise.all([
    run(dialectSql('SELECT * FROM next_project_phases WHERE owner_id = ? AND workspace_id = ? ORDER BY sort_order ASC, id ASC', 'SELECT * FROM next_project_phases WHERE owner_id = $1 AND workspace_id = $2 ORDER BY sort_order ASC, id ASC'), [owner, id]),
    run(dialectSql('SELECT * FROM next_project_milestones WHERE owner_id = ? AND workspace_id = ? ORDER BY due_date IS NULL, due_date ASC, id ASC', 'SELECT * FROM next_project_milestones WHERE owner_id = $1 AND workspace_id = $2 ORDER BY (due_date IS NULL), due_date ASC, id ASC'), [owner, id]),
    run(dialectSql(`
      SELECT t.id, t.title, t.status, t.priority, t.due_date, t.estimated_minutes, t.phase_id, t.milestone_id, t.workspace_id, t.project_id,
        (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id) AS tracked_seconds
      FROM next_workspace_tasks t
      WHERE t.owner_id = ? AND (t.workspace_id = ? OR (? IS NOT NULL AND t.project_id = ?))
      ORDER BY t.id DESC
    `, `
      SELECT t.id, t.title, t.status, t.priority, t.due_date, t.estimated_minutes, t.phase_id, t.milestone_id, t.workspace_id, t.project_id,
        (SELECT COALESCE(SUM(te.duration_seconds), 0) FROM next_task_time_entries te WHERE te.task_id = t.id AND te.owner_id = t.owner_id) AS tracked_seconds
      FROM next_workspace_tasks t
      WHERE t.owner_id = $1 AND (t.workspace_id = $2 OR ($3::bigint IS NOT NULL AND t.project_id = $4))
      ORDER BY t.id DESC
    `), [owner, id, ws.project_id, ws.project_id]),
    run(dialectSql('SELECT * FROM next_project_events WHERE owner_id = ? AND workspace_id = ? ORDER BY id DESC LIMIT 100', 'SELECT * FROM next_project_events WHERE owner_id = $1 AND workspace_id = $2 ORDER BY id DESC LIMIT 100'), [owner, id]),
    (ws.project_id || slug)
      ? run(dialectSql('SELECT id, repository, revision, status, provenance, project_id, updated_at FROM project_automation_drafts WHERE (? IS NOT NULL AND project_id = ?) OR (? <> "" AND LOWER(repository) = ?) ORDER BY updated_at DESC LIMIT 5', 'SELECT id, repository, revision, status, provenance, project_id, updated_at FROM project_automation_drafts WHERE ($1::bigint IS NOT NULL AND project_id = $2) OR ($3::text <> \'\' AND LOWER(repository) = $4) ORDER BY updated_at DESC LIMIT 5'), [ws.project_id, ws.project_id, slug, slug])
      : Promise.resolve([])
  ]);

  const totalTrackedSeconds = tasks.reduce((sum, t) => sum + Number(t.tracked_seconds || 0), 0);
  const totalEstimatedMinutes = tasks.reduce((sum, t) => sum + Number(t.estimated_minutes || 0), 0);
  const completedTasks = tasks.filter(t => t.status === 'done').length;
  const completedPhases = phases.filter(p => p.status === 'completed').length;

  return {
    data: ws,
    phases: phases.map(p => ({
      id: String(p.id),
      title: p.title,
      description: p.description || '',
      status: p.status,
      sort_order: Number(p.sort_order),
      version: Number(p.version),
      task_total: tasks.filter(t => String(t.phase_id) === String(p.id)).length,
      task_done: tasks.filter(t => String(t.phase_id) === String(p.id) && t.status === 'done').length
    })),
    milestones: milestones.map(m => ({
      id: String(m.id),
      phase_id: m.phase_id ? String(m.phase_id) : null,
      title: m.title,
      acceptance_criteria: m.acceptance_criteria || '',
      due_date: m.due_date ? String(m.due_date).slice(0, 10) : null,
      status: m.status,
      completed_at: m.completed_at,
      version: Number(m.version),
      task_total: tasks.filter(t => String(t.milestone_id) === String(m.id)).length,
      task_done: tasks.filter(t => String(t.milestone_id) === String(m.id) && t.status === 'done').length
    })),
    tasks: tasks.map(t => ({
      id: String(t.id),
      title: t.title,
      status: t.status,
      priority: t.priority,
      due_date: t.due_date ? String(t.due_date).slice(0, 10) : null,
      estimated_minutes: t.estimated_minutes !== null ? Number(t.estimated_minutes) : null,
      tracked_seconds: Number(t.tracked_seconds || 0),
      phase_id: t.phase_id ? String(t.phase_id) : null,
      milestone_id: t.milestone_id ? String(t.milestone_id) : null
    })),
    github_drafts: drafts.map(d => ({
      id: String(d.id),
      repository: d.repository,
      revision: d.revision,
      status: d.status,
      project_id: d.project_id ? String(d.project_id) : null,
      provenance: parseJson(d.provenance, {}),
      updated_at: d.updated_at
    })),
    analytics: {
      phase_total: phases.length,
      phase_completed: completedPhases,
      phase_progress_pct: phases.length ? Math.round((completedPhases / phases.length) * 100) : 0,
      milestone_total: milestones.length,
      milestone_achieved: milestones.filter(m => m.status === 'achieved').length,
      milestone_blocked: milestones.filter(m => m.status === 'blocked').length,
      task_total: tasks.length,
      task_completed: completedTasks,
      tracked_seconds: totalTrackedSeconds,
      estimated_minutes: totalEstimatedMinutes
    },
    events: events.map(e => ({
      id: String(e.id),
      event_type: e.event_type,
      summary: e.summary,
      metadata: parseJson(e.metadata, null),
      created_at: e.created_at
    }))
  };
}

export async function createProjectWorkspace(owner, input, runTx = transaction) {
  const pg = isPg();
  const data = workspaceCreateSchema.parse(input);
  return runTx(async connection => {
    let projectId = null;
    if (data.project_id !== null && data.project_id !== undefined && String(data.project_id) !== '') {
      const pid = String(data.project_id);
      const [pub] = await query(dialectSql('SELECT id FROM projects WHERE id = ?', 'SELECT id FROM projects WHERE id = $1'), [pid], connection);
      if (!pub) throw new HttpError(404, 'Linked public portfolio project not found.');
      projectId = pid;
    }

    try {
      const res = await query(dialectSql(`
        INSERT INTO next_project_workspaces (
          owner_id, project_id, title, description, goals, category, priority,
          lifecycle_state, readiness_state, repository_url, technologies,
          internal_notes, docs_markdown, resource_links, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `, `
        INSERT INTO next_project_workspaces (
          owner_id, project_id, title, description, goals, category, priority,
          lifecycle_state, readiness_state, repository_url, technologies,
          internal_notes, docs_markdown, resource_links, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING id
      `), [
        owner, projectId, data.title, data.description, data.goals, data.category, data.priority,
        data.lifecycle_state, data.readiness_state, data.repository_url, JSON.stringify(data.technologies),
        data.internal_notes, data.docs_markdown, JSON.stringify(data.resource_links)
      ], connection);
      const id = insertedId(res, pg);
      await recordEvent(connection, owner, id, 'workspace_created', `Created private project workspace "${data.title}" (${data.lifecycle_state})`, {
        project_id: projectId,
        lifecycle_state: data.lifecycle_state,
        readiness_state: data.readiness_state
      });
      return { id, version: 1 };
    } catch (err) {
      if (isDuplicateError(err)) {
        throw new HttpError(409, 'This public portfolio project already has an active private workspace.');
      }
      throw err;
    }
  });
}

export async function updateProjectWorkspace(owner, id, input, runTx = transaction) {
  const pg = isPg();
  if (!validId(id)) throw new HttpError(404, 'Project workspace not found.');
  const { version, ...patch } = workspaceUpdateSchema.parse(input);
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT * FROM next_project_workspaces WHERE id = ? AND owner_id = ? FOR UPDATE', 'SELECT * FROM next_project_workspaces WHERE id = $1 AND owner_id = $2 FOR UPDATE'), [id, owner], connection);
    if (!existing) throw new HttpError(404, 'Project workspace not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Project workspace changed concurrently. Refresh before saving.');

    const updates = [];
    const values = [];
    const assign = (col, val, cast = '') => {
      values.push(val);
      updates.push(pg ? `${col} = $${values.length}${cast}` : `${col} = ?`);
    };

    if (patch.project_id !== undefined) {
      if (patch.project_id === null || patch.project_id === '') {
        assign('project_id', null);
      } else {
        const pid = String(patch.project_id);
        const [pub] = await query(dialectSql('SELECT id FROM projects WHERE id = ?', 'SELECT id FROM projects WHERE id = $1'), [pid], connection);
        if (!pub) throw new HttpError(404, 'Linked public portfolio project not found.');
        assign('project_id', pid);
      }
    }
    if (patch.title !== undefined) assign('title', patch.title);
    if (patch.description !== undefined) assign('description', patch.description);
    if (patch.goals !== undefined) assign('goals', patch.goals);
    if (patch.category !== undefined) assign('category', patch.category);
    if (patch.priority !== undefined) assign('priority', patch.priority);
    if (patch.lifecycle_state !== undefined) assign('lifecycle_state', patch.lifecycle_state);
    if (patch.readiness_state !== undefined) assign('readiness_state', patch.readiness_state);
    if (patch.repository_url !== undefined) assign('repository_url', patch.repository_url);
    if (patch.technologies !== undefined) assign('technologies', JSON.stringify(patch.technologies), '::jsonb');
    if (patch.internal_notes !== undefined) assign('internal_notes', patch.internal_notes);
    if (patch.docs_markdown !== undefined) assign('docs_markdown', patch.docs_markdown);
    if (patch.resource_links !== undefined) assign('resource_links', JSON.stringify(patch.resource_links), '::jsonb');

    if (!updates.length) return { ok: true, version };

    try {
      const sql = pg
        ? `UPDATE next_project_workspaces SET ${updates.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND owner_id = $${values.length + 2} AND version = $${values.length + 3} RETURNING id`
        : `UPDATE next_project_workspaces SET ${updates.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND owner_id = ? AND version = ?`;
      await query(sql, [...values, id, owner, version], connection);
    } catch (err) {
      if (isDuplicateError(err)) throw new HttpError(409, 'Target public project is already linked to another workspace.');
      throw err;
    }

    if (patch.lifecycle_state && patch.lifecycle_state !== existing.lifecycle_state) {
      await recordEvent(connection, owner, id, 'lifecycle_changed', `Lifecycle transitioned from ${existing.lifecycle_state} to ${patch.lifecycle_state} (public portfolio untouched)`);
    } else if (patch.readiness_state && patch.readiness_state !== existing.readiness_state) {
      await recordEvent(connection, owner, id, 'readiness_changed', `Publication readiness changed from ${existing.readiness_state} to ${patch.readiness_state}`);
    } else if (patch.docs_markdown !== undefined && patch.docs_markdown !== existing.docs_markdown) {
      await recordEvent(connection, owner, id, 'docs_updated', 'Updated project documentation & architecture notes');
    } else {
      await recordEvent(connection, owner, id, 'workspace_updated', 'Updated project workspace metadata');
    }

    return { ok: true, version: version + 1 };
  });
}

export async function addPhase(owner, workspaceId, input, runTx = transaction) {
  const pg = isPg();
  if (!validId(workspaceId)) throw new HttpError(404, 'Project workspace not found.');
  const data = phaseCreateSchema.parse(input);
  return runTx(async connection => {
    const [ws] = await query(dialectSql('SELECT id FROM next_project_workspaces WHERE id = ? AND owner_id = ?', 'SELECT id FROM next_project_workspaces WHERE id = $1 AND owner_id = $2'), [workspaceId, owner], connection);
    if (!ws) throw new HttpError(404, 'Project workspace not found.');
    const [maxRow] = await query(dialectSql('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM next_project_phases WHERE owner_id = ? AND workspace_id = ?', 'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM next_project_phases WHERE owner_id = $1 AND workspace_id = $2'), [owner, workspaceId], connection);
    const order = data.sort_order ?? Number(maxRow.max_order) + 1;
    const res = await query(
      dialectSql(
        'INSERT INTO next_project_phases (owner_id, workspace_id, title, description, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())',
        'INSERT INTO next_project_phases (owner_id, workspace_id, title, description, status, sort_order, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id'
      ),
      [owner, workspaceId, data.title, data.description, data.status, order],
      connection
    );
    await recordEvent(connection, owner, workspaceId, 'phase_added', `Added phase "${data.title}" (${data.status})`);
    return { id: insertedId(res, pg), version: 1 };
  });
}

export async function updatePhase(owner, workspaceId, phaseId, input, runTx = transaction) {
  const pg = isPg();
  if (!validId(workspaceId) || !validId(phaseId)) throw new HttpError(404, 'Phase not found.');
  const { version, ...patch } = phaseUpdateSchema.parse(input);
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT * FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ? FOR UPDATE', 'SELECT * FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3 FOR UPDATE'), [phaseId, workspaceId, owner], connection);
    if (!existing) throw new HttpError(404, 'Phase not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Phase changed concurrently.');
    const sets = [];
    const values = [];
    const assign = (col, val) => { values.push(val); sets.push(pg ? `${col} = $${values.length}` : `${col} = ?`); };
    if (patch.title !== undefined) assign('title', patch.title);
    if (patch.description !== undefined) assign('description', patch.description);
    if (patch.status !== undefined) assign('status', patch.status);
    if (patch.sort_order !== undefined) assign('sort_order', patch.sort_order);
    if (!sets.length) return { ok: true, version };
    const sql = pg
      ? `UPDATE next_project_phases SET ${sets.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND workspace_id = $${values.length + 2} AND owner_id = $${values.length + 3} AND version = $${values.length + 4}`
      : `UPDATE next_project_phases SET ${sets.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND workspace_id = ? AND owner_id = ? AND version = ?`;
    await query(sql, [...values, phaseId, workspaceId, owner, version], connection);
    await recordEvent(connection, owner, workspaceId, 'phase_updated', `Updated phase "${patch.title || existing.title}" (${patch.status || existing.status})`);
    return { ok: true, version: version + 1 };
  });
}

export async function deletePhase(owner, workspaceId, phaseId, runTx = transaction) {
  if (!validId(workspaceId) || !validId(phaseId)) throw new HttpError(404, 'Phase not found.');
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT title FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'SELECT title FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [phaseId, workspaceId, owner], connection);
    if (!existing) throw new HttpError(404, 'Phase not found.');
    await query(dialectSql('UPDATE next_project_milestones SET phase_id = NULL WHERE owner_id = ? AND workspace_id = ? AND phase_id = ?', 'UPDATE next_project_milestones SET phase_id = NULL WHERE owner_id = $1 AND workspace_id = $2 AND phase_id = $3'), [owner, workspaceId, phaseId], connection);
    await query(dialectSql('UPDATE next_workspace_tasks SET phase_id = NULL WHERE owner_id = ? AND workspace_id = ? AND phase_id = ?', 'UPDATE next_workspace_tasks SET phase_id = NULL WHERE owner_id = $1 AND workspace_id = $2 AND phase_id = $3'), [owner, workspaceId, phaseId], connection);
    await query(dialectSql('DELETE FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'DELETE FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [phaseId, workspaceId, owner], connection);
    await recordEvent(connection, owner, workspaceId, 'phase_deleted', `Deleted phase "${existing.title}"`);
    return { ok: true };
  });
}

export async function addMilestone(owner, workspaceId, input, runTx = transaction) {
  const pg = isPg();
  if (!validId(workspaceId)) throw new HttpError(404, 'Project workspace not found.');
  const data = milestoneCreateSchema.parse(input);
  return runTx(async connection => {
    const [ws] = await query(dialectSql('SELECT id FROM next_project_workspaces WHERE id = ? AND owner_id = ?', 'SELECT id FROM next_project_workspaces WHERE id = $1 AND owner_id = $2'), [workspaceId, owner], connection);
    if (!ws) throw new HttpError(404, 'Project workspace not found.');
    let phaseId = null;
    if (data.phase_id) {
      const [ph] = await query(dialectSql('SELECT id FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'SELECT id FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [String(data.phase_id), workspaceId, owner], connection);
      if (!ph) throw new HttpError(404, 'Target phase not found in workspace.');
      phaseId = String(ph.id);
    }
    const completedSql = data.status === 'achieved' ? (pg ? 'CURRENT_TIMESTAMP' : 'UTC_TIMESTAMP()') : 'NULL';
    const res = await query(
      pg
        ? `INSERT INTO next_project_milestones (owner_id, workspace_id, phase_id, title, acceptance_criteria, due_date, status, completed_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, ${completedSql}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id`
        : `INSERT INTO next_project_milestones (owner_id, workspace_id, phase_id, title, acceptance_criteria, due_date, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ${completedSql}, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      [owner, workspaceId, phaseId, data.title, data.acceptance_criteria, data.due_date, data.status],
      connection
    );
    await recordEvent(connection, owner, workspaceId, 'milestone_added', `Added milestone "${data.title}" (${data.status})`);
    return { id: insertedId(res, pg), version: 1 };
  });
}

export async function updateMilestone(owner, workspaceId, msId, input, runTx = transaction) {
  const pg = isPg();
  if (!validId(workspaceId) || !validId(msId)) throw new HttpError(404, 'Milestone not found.');
  const { version, ...patch } = milestoneUpdateSchema.parse(input);
  return runTx(async connection => {
    const [existing] = await query(dialectSql('SELECT * FROM next_project_milestones WHERE id = ? AND workspace_id = ? AND owner_id = ? FOR UPDATE', 'SELECT * FROM next_project_milestones WHERE id = $1 AND workspace_id = $2 AND owner_id = $3 FOR UPDATE'), [msId, workspaceId, owner], connection);
    if (!existing) throw new HttpError(404, 'Milestone not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Milestone changed concurrently.');
    const sets = [];
    const values = [];
    const assign = (col, val) => { values.push(val); sets.push(pg ? `${col} = $${values.length}` : `${col} = ?`); };
    if (patch.phase_id !== undefined) {
      if (!patch.phase_id) { sets.push('phase_id = NULL'); }
      else {
        const [ph] = await query(dialectSql('SELECT id FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'SELECT id FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [String(patch.phase_id), workspaceId, owner], connection);
        if (!ph) throw new HttpError(404, 'Target phase not found.');
        assign('phase_id', String(ph.id));
      }
    }
    if (patch.title !== undefined) assign('title', patch.title);
    if (patch.acceptance_criteria !== undefined) assign('acceptance_criteria', patch.acceptance_criteria);
    if (patch.due_date !== undefined) assign('due_date', patch.due_date);
    if (patch.status !== undefined) {
      assign('status', patch.status);
      if (patch.status === 'achieved' && existing.status !== 'achieved') sets.push(pg ? 'completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)' : 'completed_at = COALESCE(completed_at, UTC_TIMESTAMP())');
      else if (patch.status !== 'achieved' && existing.status === 'achieved') sets.push('completed_at = NULL');
    }
    if (!sets.length) return { ok: true, version };
    const sql = pg
      ? `UPDATE next_project_milestones SET ${sets.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND workspace_id = $${values.length + 2} AND owner_id = $${values.length + 3} AND version = $${values.length + 4}`
      : `UPDATE next_project_milestones SET ${sets.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND workspace_id = ? AND owner_id = ? AND version = ?`;
    await query(sql, [...values, msId, workspaceId, owner, version], connection);
    await recordEvent(connection, owner, workspaceId, 'milestone_updated', `Updated milestone "${patch.title || existing.title}" (${patch.status || existing.status})`);
    return { ok: true, version: version + 1 };
  });
}

export async function linkWorkspaceTask(owner, workspaceId, input, runTx = transaction) {
  if (!validId(workspaceId)) throw new HttpError(404, 'Project workspace not found.');
  const data = taskLinkSchema.parse(input);
  const taskId = String(data.task_id);
  return runTx(async connection => {
    const [ws] = await query(dialectSql('SELECT id, project_id, title FROM next_project_workspaces WHERE id = ? AND owner_id = ?', 'SELECT id, project_id, title FROM next_project_workspaces WHERE id = $1 AND owner_id = $2'), [workspaceId, owner], connection);
    if (!ws) throw new HttpError(404, 'Project workspace not found.');
    const [task] = await query(dialectSql('SELECT id, title FROM next_workspace_tasks WHERE id = ? AND owner_id = ?', 'SELECT id, title FROM next_workspace_tasks WHERE id = $1 AND owner_id = $2'), [taskId, owner], connection);
    if (!task) throw new HttpError(404, 'Task not found.');
    let phaseId = null;
    if (data.phase_id) {
      const [ph] = await query(dialectSql('SELECT id FROM next_project_phases WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'SELECT id FROM next_project_phases WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [String(data.phase_id), workspaceId, owner], connection);
      if (!ph) throw new HttpError(404, 'Phase not found in workspace.');
      phaseId = String(ph.id);
    }
    let milestoneId = null;
    if (data.milestone_id) {
      const [ms] = await query(dialectSql('SELECT id FROM next_project_milestones WHERE id = ? AND workspace_id = ? AND owner_id = ?', 'SELECT id FROM next_project_milestones WHERE id = $1 AND workspace_id = $2 AND owner_id = $3'), [String(data.milestone_id), workspaceId, owner], connection);
      if (!ms) throw new HttpError(404, 'Milestone not found in workspace.');
      milestoneId = String(ms.id);
    }
    await query(
      dialectSql(
        'UPDATE next_workspace_tasks SET workspace_id = ?, phase_id = ?, milestone_id = ?, project_id = COALESCE(project_id, ?), project_name = CASE WHEN project_name = "" THEN ? ELSE project_name END, updated_at = UTC_TIMESTAMP() WHERE id = ? AND owner_id = ?',
        "UPDATE next_workspace_tasks SET workspace_id = $1, phase_id = $2, milestone_id = $3, project_id = COALESCE(project_id, $4), project_name = CASE WHEN project_name = '' THEN $5 ELSE project_name END, updated_at = CURRENT_TIMESTAMP WHERE id = $6 AND owner_id = $7"
      ),
      [workspaceId, phaseId, milestoneId, ws.project_id || null, ws.title, taskId, owner],
      connection
    );
    await recordEvent(connection, owner, workspaceId, 'task_linked', `Linked task #${taskId} "${task.title}"`);
    return { ok: true };
  });
}

export async function unlinkWorkspaceTask(owner, workspaceId, taskId, runTx = transaction) {
  const pg = isPg();
  if (!validId(workspaceId) || !validId(taskId)) throw new HttpError(404, 'Task link not found.');
  return runTx(async connection => {
    const res = await query(
      dialectSql(
        'UPDATE next_workspace_tasks SET workspace_id = NULL, phase_id = NULL, milestone_id = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ? AND workspace_id = ? AND owner_id = ?',
        'UPDATE next_workspace_tasks SET workspace_id = NULL, phase_id = NULL, milestone_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND workspace_id = $2 AND owner_id = $3 RETURNING id'
      ),
      [taskId, workspaceId, owner],
      connection
    );
    if (!affectedCount(res, pg)) throw new HttpError(404, 'Task link not found.');
    await recordEvent(connection, owner, workspaceId, 'task_unlinked', `Unlinked task #${taskId}`);
    return { ok: true };
  });
}
