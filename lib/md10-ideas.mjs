import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';
import { extractDocumentContent, safeExternalHref } from './knowledge-text.mjs';

export const ideaStages = ['saved', 'researching', 'on_hold', 'ready', 'converted', 'archived'];
export const ideaPriorities = ['low', 'normal', 'high'];
export const aiProviders = ['chatgpt', 'gemini', 'claude', 'other'];
export const conversationImportMethods = ['pasted', 'file_export', 'share_link'];
export const resourceKinds = ['website', 'github', 'tutorial', 'dataset', 'tool', 'reference'];
export const roadmapKinds = ['research_task', 'phase', 'milestone'];
export const roadmapStatuses = ['planned', 'in_progress', 'completed'];
export const reminderStatuses = ['pending', 'snoozed', 'done', 'dismissed'];

export const validIdeaId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const tagSchema = z.string().trim().min(1).max(40);

const optionalHttpUrl = z.string().trim().max(2048).refine(
  val => val === '' || /^https?:\/\/[^\s]+$/i.test(val),
  'Only http:// or https:// URLs are allowed.'
);

const requiredHttpUrl = z.string().trim().min(1).max(2048).refine(
  val => /^https?:\/\/[^\s]+$/i.test(val),
  'Only http:// or https:// URLs are allowed.'
);

export const researchWorkspaceSchema = z.object({
  technical_notes: z.string().trim().max(20000).default(''),
  architecture: z.string().trim().max(20000).default(''),
  findings: z.string().trim().max(20000).default(''),
  unresolved_questions: z.string().trim().max(15000).default(''),
  feasibility: z.string().trim().max(15000).default('')
}).strict();

export const businessResearchSchema = z.object({
  target_market: z.string().trim().max(10000).default(''),
  competitors: z.string().trim().max(10000).default(''),
  estimated_costs: z.string().trim().max(10000).default(''),
  monetization_ideas: z.string().trim().max(10000).default(''),
  business_model: z.string().trim().max(10000).default(''),
  cost_assumptions: z.string().trim().max(10000).default(''),
  verified_facts: z.string().trim().max(10000).default('')
}).strict();

export const technicalResearchSchema = z.object({
  stacks: z.array(z.string().trim().min(1).max(60)).max(24).default([]),
  models: z.array(z.string().trim().min(1).max(80)).max(24).default([]),
  infrastructure: z.string().trim().max(10000).default(''),
  hardware: z.string().trim().max(10000).default(''),
  dependencies: z.string().trim().max(10000).default('')
}).strict();

export const ideaCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(20000).default(''),
  category: z.string().trim().max(80).default(''),
  collection_name: z.string().trim().max(80).default(''),
  tags: z.array(tagSchema).max(20).default([]),
  priority: z.enum(ideaPriorities).default('normal'),
  stage: z.enum(['saved', 'researching', 'on_hold', 'ready', 'archived']).default('saved'),
  problem_statement: z.string().trim().max(15000).default(''),
  target_audience: z.string().trim().max(10000).default(''),
  proposed_solution: z.string().trim().max(15000).default(''),
  business_opportunity: z.string().trim().max(15000).default(''),
  research_notes: researchWorkspaceSchema.optional(),
  business_research: businessResearchSchema.optional(),
  technical_research: technicalResearchSchema.optional(),
  revisit_at: z.iso.date().nullable().default(null)
}).strict();

export const ideaUpdateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(20000).optional(),
  category: z.string().trim().max(80).optional(),
  collection_name: z.string().trim().max(80).optional(),
  tags: z.array(tagSchema).max(20).optional(),
  priority: z.enum(ideaPriorities).optional(),
  stage: z.enum(ideaStages).optional(),
  problem_statement: z.string().trim().max(15000).optional(),
  target_audience: z.string().trim().max(10000).optional(),
  proposed_solution: z.string().trim().max(15000).optional(),
  business_opportunity: z.string().trim().max(15000).optional(),
  research_notes: researchWorkspaceSchema.optional(),
  business_research: businessResearchSchema.optional(),
  technical_research: technicalResearchSchema.optional(),
  revisit_at: z.iso.date().nullable().optional(),
  revision_summary: z.string().trim().max(255).optional(),
  version: z.number().int().positive()
}).strict();

export const conversationCreateSchema = z.object({
  provider: z.enum(aiProviders).default('chatgpt'),
  title: z.string().trim().min(1).max(255),
  import_method: z.enum(conversationImportMethods).default('pasted'),
  share_url: optionalHttpUrl.default(''),
  source_filename: z.string().trim().max(255).default(''),
  content: z.string().trim().min(1).max(250000)
}).strict().superRefine((val, ctx) => {
  if (val.import_method === 'share_link' && !val.share_url) {
    ctx.addIssue({ code: 'custom', path: ['share_url'], message: 'Provide a valid http:// or https:// share URL.' });
  }
});

export const documentCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  filename: z.string().trim().min(1).max(255),
  mime_type: z.string().trim().max(120).default(''),
  content_text: z.string().max(1100000).nullable().optional(),
  base64_data: z.string().max(1500000).nullable().optional(),
  notes: z.string().trim().max(5000).default('')
}).strict();

export const resourceCreateSchema = z.object({
  kind: z.enum(resourceKinds).default('website'),
  title: z.string().trim().min(1).max(255),
  url: requiredHttpUrl,
  collection_name: z.string().trim().max(80).default(''),
  notes: z.string().trim().max(5000).default('')
}).strict();

export const roadmapCreateSchema = z.object({
  item_kind: z.enum(roadmapKinds).default('research_task'),
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(10000).default(''),
  acceptance_criteria: z.string().trim().max(5000).default(''),
  status: z.enum(roadmapStatuses).default('planned'),
  due_date: z.iso.date().nullable().default(null),
  linked_task_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  sort_order: z.number().int().min(0).max(10000).optional()
}).strict();

export const roadmapUpdateSchema = z.object({
  item_kind: z.enum(roadmapKinds).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(10000).optional(),
  acceptance_criteria: z.string().trim().max(5000).optional(),
  status: z.enum(roadmapStatuses).optional(),
  due_date: z.iso.date().nullable().optional(),
  linked_task_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  sort_order: z.number().int().min(0).max(10000).optional(),
  version: z.number().int().positive()
}).strict();

export const reminderCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  remind_at: z.iso.date(),
  status: z.enum(reminderStatuses).default('pending'),
  notes: z.string().trim().max(500).default('')
}).strict();

export const reminderUpdateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  remind_at: z.iso.date().optional(),
  status: z.enum(reminderStatuses).optional(),
  notes: z.string().trim().max(500).optional(),
  version: z.number().int().positive()
}).strict();

export const convertIdeaSchema = z.object({
  version: z.number().int().positive(),
  title: z.string().trim().min(1).max(255).optional(),
  lifecycle_state: z.enum(['planning', 'active', 'testing', 'on_hold']).default('planning'),
  internal_notes: z.string().trim().max(5000).default('')
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

function isoDate(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val);
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : null;
}

function formatIdea(row) {
  const researchNotes = researchWorkspaceSchema.parse(parseJson(row.research_notes, {}));
  const businessResearch = businessResearchSchema.parse(parseJson(row.business_research, {}));
  const technicalResearch = technicalResearchSchema.parse(parseJson(row.technical_research, {}));
  const tags = parseJson(row.tags, []);
  return {
    id: String(row.id),
    title: row.title,
    description: row.description,
    category: row.category,
    collection_name: row.collection_name,
    tags: Array.isArray(tags) ? tags : [],
    priority: row.priority,
    stage: row.stage,
    problem_statement: row.problem_statement,
    target_audience: row.target_audience,
    proposed_solution: row.proposed_solution,
    business_opportunity: row.business_opportunity,
    research_notes: researchNotes,
    business_research: {
      ...businessResearch,
      estimate_disclaimer: 'User estimates and assumptions are unverified projections.'
    },
    technical_research: technicalResearch,
    revisit_at: isoDate(row.revisit_at),
    converted_workspace_id: row.converted_workspace_id ? String(row.converted_workspace_id) : null,
    converted_at: row.converted_at || null,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at,
    conversation_count: row.conversation_count !== undefined ? Number(row.conversation_count) : undefined,
    document_count: row.document_count !== undefined ? Number(row.document_count) : undefined,
    resource_count: row.resource_count !== undefined ? Number(row.resource_count) : undefined
  };
}

async function recordIdeaRevision(connection, owner, ideaId, summary, snapshot) {
  const countRows = await query(dialectSql(
    'SELECT COALESCE(MAX(revision_num), 0) AS max_rev FROM next_idea_revisions WHERE owner_id=? AND idea_id=?',
    'SELECT COALESCE(MAX(revision_num), 0) AS max_rev FROM next_idea_revisions WHERE owner_id=$1 AND idea_id=$2'
  ), [owner, ideaId], connection);
  const nextRev = Number(countRows[0]?.max_rev || 0) + 1;
  await query(dialectSql(
    'INSERT INTO next_idea_revisions (owner_id, idea_id, revision_num, summary, snapshot, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
    'INSERT INTO next_idea_revisions (owner_id, idea_id, revision_num, summary, snapshot, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)'
  ), [owner, ideaId, nextRev, summary.slice(0, 255), JSON.stringify(snapshot)], connection);
}

async function ensureIdeaOwned(owner, ideaId, connection = null, forUpdate = false) {
  if (!validIdeaId(String(ideaId))) throw new HttpError(404, 'Idea not found.');
  const suffix = forUpdate ? ' FOR UPDATE' : '';
  const rows = await query(dialectSql(
    `SELECT * FROM next_ideas WHERE id=? AND owner_id=?${suffix}`,
    `SELECT * FROM next_ideas WHERE id=$1 AND owner_id=$2${suffix}`
  ), [ideaId, owner], connection || undefined);
  if (!rows.length) throw new HttpError(404, 'Idea not found.');
  return rows[0];
}

export async function getIdeaOverview(owner, run = query) {
  const [countsRow] = await run(dialectSql(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(stage = 'saved'), 0) AS saved,
      COALESCE(SUM(stage = 'researching'), 0) AS researching,
      COALESCE(SUM(stage = 'on_hold'), 0) AS on_hold,
      COALESCE(SUM(stage = 'ready'), 0) AS \`ready\`,
      COALESCE(SUM(stage = 'converted'), 0) AS converted,
      COALESCE(SUM(stage = 'archived'), 0) AS archived
    FROM next_ideas
    WHERE owner_id = ?
  `, `
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE stage = 'saved') AS saved,
      COUNT(*) FILTER (WHERE stage = 'researching') AS researching,
      COUNT(*) FILTER (WHERE stage = 'on_hold') AS on_hold,
      COUNT(*) FILTER (WHERE stage = 'ready') AS ready,
      COUNT(*) FILTER (WHERE stage = 'converted') AS converted,
      COUNT(*) FILTER (WHERE stage = 'archived') AS archived
    FROM next_ideas
    WHERE owner_id = $1
  `), [owner]);

  const [remRow] = await run(dialectSql(`
    SELECT
      COUNT(*) AS pending_reminders,
      COALESCE(SUM(remind_at <= UTC_DATE()), 0) AS due_reminders
    FROM next_idea_reminders
    WHERE owner_id = ? AND status IN ('pending', 'snoozed')
  `, `
    SELECT
      COUNT(*) AS pending_reminders,
      COUNT(*) FILTER (WHERE remind_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date) AS due_reminders
    FROM next_idea_reminders
    WHERE owner_id = $1 AND status IN ('pending', 'snoozed')
  `), [owner]);

  const recent = await run(dialectSql(
    'SELECT * FROM next_ideas WHERE owner_id=? ORDER BY updated_at DESC, id DESC LIMIT 6',
    'SELECT * FROM next_ideas WHERE owner_id=$1 ORDER BY updated_at DESC, id DESC LIMIT 6'
  ), [owner]);

  return {
    metrics: {
      total: Number(countsRow?.total || 0),
      saved: Number(countsRow?.saved || 0),
      researching: Number(countsRow?.researching || 0),
      on_hold: Number(countsRow?.on_hold || 0),
      ready: Number(countsRow?.ready || 0),
      converted: Number(countsRow?.converted || 0),
      archived: Number(countsRow?.archived || 0),
      pending_reminders: Number(remRow?.pending_reminders || 0),
      due_reminders: Number(remRow?.due_reminders || 0)
    },
    recent: recent.map(formatIdea)
  };
}

export async function listIdeas(owner, url, run = query) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const stage = (sp.get('stage') || '').trim();
  const priority = (sp.get('priority') || '').trim();
  const category = (sp.get('category') || '').trim().slice(0, 80);
  const collection = (sp.get('collection') || '').trim().slice(0, 80);
  const tag = (sp.get('tag') || '').trim().slice(0, 40);
  const dateFrom = (sp.get('date_from') || '').trim();
  const dateTo = (sp.get('date_to') || '').trim();
  const page = Math.max(1, Math.min(200, Number(sp.get('page')) || 1));
  const limit = Math.max(1, Math.min(50, Number(sp.get('limit')) || 20));
  const offset = (page - 1) * limit;

  const wb = whereBuilder(pg);
  wb.add('i.owner_id = ?', p => `i.owner_id = ${p}`, owner);

  if (stage && stage !== 'all') {
    if (!ideaStages.includes(stage)) throw new HttpError(400, 'Invalid idea lifecycle stage.');
    wb.add('i.stage = ?', p => `i.stage = ${p}`, stage);
  }
  if (priority && priority !== 'all') {
    if (!ideaPriorities.includes(priority)) throw new HttpError(400, 'Invalid priority filter.');
    wb.add('i.priority = ?', p => `i.priority = ${p}`, priority);
  }
  if (category) {
    wb.add('i.category = ?', p => `i.category = ${p}`, category);
  }
  if (collection) {
    wb.add('i.collection_name = ?', p => `i.collection_name = ${p}`, collection);
  }
  if (tag) {
    wb.add(
      'JSON_CONTAINS(COALESCE(i.tags, JSON_ARRAY()), JSON_QUOTE(?))',
      p => `COALESCE(i.tags, '[]'::jsonb) @> jsonb_build_array(${p}::text)`,
      tag
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    wb.add(
      'DATE(i.updated_at) >= ?',
      p => `(i.updated_at AT TIME ZONE 'UTC')::date >= ${p}::date`,
      dateFrom
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    wb.add(
      'DATE(i.updated_at) <= ?',
      p => `(i.updated_at AT TIME ZONE 'UTC')::date <= ${p}::date`,
      dateTo
    );
  }
  if (search) {
    const pat = `%${search}%`;
    wb.add(
      '(i.title LIKE ? OR i.description LIKE ? OR i.problem_statement LIKE ? OR i.proposed_solution LIKE ? OR i.category LIKE ? OR i.collection_name LIKE ?)',
      (p1, p2, p3, p4, p5, p6) => `(i.title ILIKE ${p1} OR i.description ILIKE ${p2} OR i.problem_statement ILIKE ${p3} OR i.proposed_solution ILIKE ${p4} OR COALESCE(i.category, '') ILIKE ${p5} OR COALESCE(i.collection_name, '') ILIKE ${p6})`,
      pat, pat, pat, pat, pat, pat
    );
  }

  const sqlWhere = wb.where();
  const [cnt] = await run(`SELECT COUNT(*) AS count FROM next_ideas i ${sqlWhere}`, wb.values);
  const rows = await run(`
    SELECT i.*,
      (SELECT COUNT(*) FROM next_idea_conversations c WHERE c.owner_id = i.owner_id AND c.idea_id = i.id) AS conversation_count,
      (SELECT COUNT(*) FROM next_idea_documents d WHERE d.owner_id = i.owner_id AND d.idea_id = i.id) AS document_count,
      (SELECT COUNT(*) FROM next_idea_resources r WHERE r.owner_id = i.owner_id AND r.idea_id = i.id) AS resource_count
    FROM next_ideas i
    ${sqlWhere}
    ORDER BY i.updated_at DESC, i.id DESC
    LIMIT ${limit} OFFSET ${offset}
  `, wb.values);

  return {
    data: rows.map(formatIdea),
    count: Number(cnt?.count || 0),
    page,
    limit
  };
}

export async function getIdeaDetail(owner, ideaId, run = query) {
  const ideaRow = await ensureIdeaOwned(owner, ideaId, null, false);
  const [conversations, documents, resources, roadmap, reminders, revisions, kbLinks, tasks] = await Promise.all([
    run(dialectSql(
      'SELECT id, provider, title, import_method, share_url, source_filename, content, untrusted_notice, created_at FROM next_idea_conversations WHERE owner_id=? AND idea_id=? ORDER BY created_at DESC, id DESC',
      'SELECT id, provider, title, import_method, share_url, source_filename, content, untrusted_notice, created_at FROM next_idea_conversations WHERE owner_id=$1 AND idea_id=$2 ORDER BY created_at DESC, id DESC'
    ), [owner, ideaId]),
    run(dialectSql(
      'SELECT id, title, doc_type, filename, mime_type, byte_size, extracted_text, notes, extraction_status, created_at, updated_at FROM next_idea_documents WHERE owner_id=? AND idea_id=? ORDER BY updated_at DESC, id DESC',
      'SELECT id, title, doc_type, filename, mime_type, byte_size, extracted_text, notes, extraction_status, created_at, updated_at FROM next_idea_documents WHERE owner_id=$1 AND idea_id=$2 ORDER BY updated_at DESC, id DESC'
    ), [owner, ideaId]),
    run(dialectSql(
      'SELECT id, kind, title, url, collection_name, notes, created_at FROM next_idea_resources WHERE owner_id=? AND idea_id=? ORDER BY created_at DESC, id DESC',
      'SELECT id, kind, title, url, collection_name, notes, created_at FROM next_idea_resources WHERE owner_id=$1 AND idea_id=$2 ORDER BY created_at DESC, id DESC'
    ), [owner, ideaId]),
    run(dialectSql(
      'SELECT id, item_kind, title, description, acceptance_criteria, status, due_date, linked_task_id, sort_order, version, created_at, updated_at FROM next_idea_roadmap_items WHERE owner_id=? AND idea_id=? ORDER BY sort_order ASC, id ASC',
      'SELECT id, item_kind, title, description, acceptance_criteria, status, due_date, linked_task_id, sort_order, version, created_at, updated_at FROM next_idea_roadmap_items WHERE owner_id=$1 AND idea_id=$2 ORDER BY sort_order ASC, id ASC'
    ), [owner, ideaId]),
    run(dialectSql(
      'SELECT id, title, remind_at, status, notes, version, created_at, updated_at FROM next_idea_reminders WHERE owner_id=? AND idea_id=? ORDER BY remind_at ASC, id DESC',
      'SELECT id, title, remind_at, status, notes, version, created_at, updated_at FROM next_idea_reminders WHERE owner_id=$1 AND idea_id=$2 ORDER BY remind_at ASC, id DESC'
    ), [owner, ideaId]),
    run(dialectSql(
      'SELECT id, revision_num, summary, snapshot, created_at FROM next_idea_revisions WHERE owner_id=? AND idea_id=? ORDER BY revision_num DESC LIMIT 30',
      'SELECT id, revision_num, summary, snapshot, created_at FROM next_idea_revisions WHERE owner_id=$1 AND idea_id=$2 ORDER BY revision_num DESC LIMIT 30'
    ), [owner, ideaId]),
    run(dialectSql(
      "SELECT l.id, l.document_id, l.relation_label, d.title AS document_title, d.format FROM next_kb_links l JOIN next_kb_documents d ON d.id=l.document_id AND d.owner_id=l.owner_id WHERE l.owner_id=? AND l.target_type='idea' AND l.target_id=? ORDER BY l.id DESC",
      "SELECT l.id, l.document_id, l.relation_label, d.title AS document_title, d.format FROM next_kb_links l JOIN next_kb_documents d ON d.id=l.document_id AND d.owner_id=l.owner_id WHERE l.owner_id=$1 AND l.target_type='idea' AND l.target_id=$2 ORDER BY l.id DESC"
    ), [owner, String(ideaId)]).catch(() => []),
    run(dialectSql(
      'SELECT id, title, status, priority FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40',
      'SELECT id, title, status, priority FROM next_workspace_tasks WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'
    ), [owner]).catch(() => [])
  ]);

  let convertedWorkspace = null;
  if (ideaRow.converted_workspace_id) {
    const wsRows = await run(dialectSql(
      'SELECT id, title, lifecycle_state, readiness_state, updated_at FROM next_project_workspaces WHERE id=? AND owner_id=?',
      'SELECT id, title, lifecycle_state, readiness_state, updated_at FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'
    ), [ideaRow.converted_workspace_id, owner]).catch(() => []);
    if (wsRows.length) {
      convertedWorkspace = { ...wsRows[0], id: String(wsRows[0].id) };
    }
  }

  return {
    idea: formatIdea(ideaRow),
    conversations: conversations.map(r => ({ ...r, id: String(r.id) })),
    documents: documents.map(r => ({ ...r, id: String(r.id), byte_size: Number(r.byte_size) })),
    resources: resources.map(r => ({ ...r, id: String(r.id) })),
    roadmap: roadmap.map(r => ({
      ...r,
      id: String(r.id),
      due_date: isoDate(r.due_date),
      linked_task_id: r.linked_task_id ? String(r.linked_task_id) : null,
      version: Number(r.version)
    })),
    reminders: reminders.map(r => ({ ...r, id: String(r.id), remind_at: isoDate(r.remind_at), version: Number(r.version) })),
    revisions: revisions.map(r => ({ ...r, id: String(r.id), revision_num: Number(r.revision_num), snapshot: parseJson(r.snapshot, {}) })),
    knowledge_links: kbLinks.map(r => ({ ...r, id: String(r.id), document_id: String(r.document_id) })),
    available_tasks: tasks.map(t => ({ ...t, id: String(t.id) })),
    converted_workspace: convertedWorkspace
  };
}

export async function createIdea(owner, rawInput, withTransaction = transaction) {
  const input = ideaCreateSchema.parse(rawInput);
  const researchNotes = researchWorkspaceSchema.parse(input.research_notes || {});
  const businessResearch = businessResearchSchema.parse(input.business_research || {});
  const technicalResearch = technicalResearchSchema.parse(input.technical_research || {});
  const pg = isPg();

  const created = await withTransaction(async connection => {
    const res = await query(dialectSql(`
      INSERT INTO next_ideas (
        owner_id, title, description, category, collection_name, tags, priority, stage,
        problem_statement, target_audience, proposed_solution, business_opportunity,
        research_notes, business_research, technical_research, revisit_at,
        version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_ideas (
        owner_id, title, description, category, collection_name, tags, priority, stage,
        problem_statement, target_audience, proposed_solution, business_opportunity,
        research_notes, business_research, technical_research, revisit_at,
        version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15::jsonb, $16, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `), [
      owner, input.title, input.description, input.category, input.collection_name,
      JSON.stringify(input.tags), input.priority, input.stage,
      input.problem_statement, input.target_audience, input.proposed_solution, input.business_opportunity,
      JSON.stringify(researchNotes), JSON.stringify(businessResearch), JSON.stringify(technicalResearch),
      input.revisit_at
    ], connection);

    const ideaId = insertedId(res, pg);
    await recordIdeaRevision(connection, owner, ideaId, 'Initial idea recorded', {
      title: input.title,
      stage: input.stage,
      priority: input.priority,
      category: input.category
    });
    const [row] = await query(dialectSql(
      'SELECT * FROM next_ideas WHERE id=? AND owner_id=?',
      'SELECT * FROM next_ideas WHERE id=$1 AND owner_id=$2'
    ), [ideaId, owner], connection);
    return formatIdea(row);
  });

  return { idea: created };
}

export async function updateIdea(owner, ideaId, rawInput, withTransaction = transaction) {
  const input = ideaUpdateSchema.parse(rawInput);
  const pg = isPg();

  const updated = await withTransaction(async connection => {
    const current = await ensureIdeaOwned(owner, ideaId, connection, true);
    if (Number(current.version) !== input.version) {
      throw new HttpError(409, 'Version conflict. Refresh the idea before saving changes.');
    }
    if (current.stage === 'converted' && input.stage && input.stage !== 'converted' && input.stage !== 'archived') {
      throw new HttpError(409, 'Converted ideas can only remain converted or be archived.');
    }
    if (input.stage === 'converted' && !current.converted_workspace_id) {
      throw new HttpError(400, 'Use the Convert to Project action to move an idea into converted state.');
    }

    const nextResearch = input.research_notes !== undefined
      ? researchWorkspaceSchema.parse(input.research_notes)
      : parseJson(current.research_notes, {});
    const nextBusiness = input.business_research !== undefined
      ? businessResearchSchema.parse(input.business_research)
      : parseJson(current.business_research, {});
    const nextTech = input.technical_research !== undefined
      ? technicalResearchSchema.parse(input.technical_research)
      : parseJson(current.technical_research, {});

    const nextTitle = input.title ?? current.title;
    const nextStage = input.stage ?? current.stage;
    const nextPriority = input.priority ?? current.priority;
    const nextCategory = input.category ?? current.category;

    const upd = await query(dialectSql(`
      UPDATE next_ideas SET
        title = ?, description = ?, category = ?, collection_name = ?, tags = ?,
        priority = ?, stage = ?, problem_statement = ?, target_audience = ?,
        proposed_solution = ?, business_opportunity = ?,
        research_notes = ?, business_research = ?, technical_research = ?,
        revisit_at = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND version = ?
    `, `
      UPDATE next_ideas SET
        title = $1, description = $2, category = $3, collection_name = $4, tags = $5::jsonb,
        priority = $6, stage = $7, problem_statement = $8, target_audience = $9,
        proposed_solution = $10, business_opportunity = $11,
        research_notes = $12::jsonb, business_research = $13::jsonb, technical_research = $14::jsonb,
        revisit_at = $15, version = version + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = $16 AND owner_id = $17 AND version = $18
      RETURNING id
    `), [
      nextTitle,
      input.description ?? current.description,
      nextCategory,
      input.collection_name ?? current.collection_name,
      JSON.stringify(input.tags ?? parseJson(current.tags, [])),
      nextPriority,
      nextStage,
      input.problem_statement ?? current.problem_statement,
      input.target_audience ?? current.target_audience,
      input.proposed_solution ?? current.proposed_solution,
      input.business_opportunity ?? current.business_opportunity,
      JSON.stringify(nextResearch),
      JSON.stringify(nextBusiness),
      JSON.stringify(nextTech),
      input.revisit_at === undefined ? isoDate(current.revisit_at) : input.revisit_at,
      ideaId,
      owner,
      input.version
    ], connection);

    const summary = input.revision_summary || (input.stage && input.stage !== current.stage
      ? `Stage changed: ${current.stage} -> ${input.stage}`
      : 'Updated idea research and specification');

    await recordIdeaRevision(connection, owner, ideaId, summary, {
      title: nextTitle,
      stage: nextStage,
      priority: nextPriority,
      category: nextCategory
    });

    const [row] = await query(dialectSql(
      'SELECT * FROM next_ideas WHERE id=? AND owner_id=?',
      'SELECT * FROM next_ideas WHERE id=$1 AND owner_id=$2'
    ), [ideaId, owner], connection);
    return formatIdea(row);
  });

  return { idea: updated };
}

export async function createIdeaFromConversation(owner, {title,notes,content}) {
  const conversation = conversationCreateSchema.parse({title,content,provider:'chatgpt'});
  return transaction(async connection => {
    const result = await createIdea(owner, {title, description:notes}, callback => callback(connection));
    await addIdeaConversation(owner, result.idea.id, conversation, (sql, values) => query(sql, values, connection), connection);
    return result;
  });
}

export async function addIdeaConversation(owner, ideaId, rawInput, run = query, connection = null) {
  await ensureIdeaOwned(owner, ideaId, connection);
  const pg = isPg();
  const input = conversationCreateSchema.parse(rawInput);
  const safeShare = input.share_url ? safeExternalHref(input.share_url) : '';
  if (input.share_url && !safeShare) {
    throw new HttpError(400, 'Invalid share link protocol.');
  }
  const res = await run(dialectSql(`
    INSERT INTO next_idea_conversations (
      owner_id, idea_id, provider, title, import_method, share_url, source_filename, content, untrusted_notice, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Imported as untrusted text', UTC_TIMESTAMP())
  `, `
    INSERT INTO next_idea_conversations (
      owner_id, idea_id, provider, title, import_method, share_url, source_filename, content, untrusted_notice, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Imported as untrusted text', CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, ideaId, input.provider, input.title, input.import_method, safeShare || '', input.source_filename, input.content]);
  await run(dialectSql(
    'UPDATE next_ideas SET updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?',
    'UPDATE next_ideas SET updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND owner_id=$2'
  ), [ideaId, owner]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_conversations WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_conversations WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { conversation: { ...row, id: String(row.id) } };
}

export async function deleteIdeaConversation(owner, ideaId, convId, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(convId))) throw new HttpError(404, 'Conversation not found.');
  const res = await run(dialectSql(
    'DELETE FROM next_idea_conversations WHERE id=? AND idea_id=? AND owner_id=?',
    'DELETE FROM next_idea_conversations WHERE id=$1 AND idea_id=$2 AND owner_id=$3 RETURNING id'
  ), [convId, ideaId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Conversation not found.');
  return { ok: true };
}

export async function addIdeaDocument(owner, ideaId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  const input = documentCreateSchema.parse(rawInput);
  const extracted = extractDocumentContent({
    filename: input.filename,
    mimeType: input.mime_type,
    contentText: input.content_text,
    base64Data: input.base64_data
  });
  if (!extracted.ok) throw new HttpError(400, extracted.error);

  const res = await run(dialectSql(`
    INSERT INTO next_idea_documents (
      owner_id, idea_id, title, doc_type, filename, mime_type, byte_size, extracted_text, notes, extraction_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_idea_documents (
      owner_id, idea_id, title, doc_type, filename, mime_type, byte_size, extracted_text, notes, extraction_status, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, ideaId, input.title, extracted.docType, extracted.filename, extracted.mimeType,
    extracted.byteSize, extracted.extractedText, input.notes, extracted.extractionStatus
  ]);
  await run(dialectSql(
    'UPDATE next_ideas SET updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?',
    'UPDATE next_ideas SET updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND owner_id=$2'
  ), [ideaId, owner]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_documents WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_documents WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { document: { ...row, id: String(row.id), byte_size: Number(row.byte_size) } };
}

export async function deleteIdeaDocument(owner, ideaId, docId, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(docId))) throw new HttpError(404, 'Document not found.');
  const res = await run(dialectSql(
    'DELETE FROM next_idea_documents WHERE id=? AND idea_id=? AND owner_id=?',
    'DELETE FROM next_idea_documents WHERE id=$1 AND idea_id=$2 AND owner_id=$3 RETURNING id'
  ), [docId, ideaId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Document not found.');
  return { ok: true };
}

export async function addIdeaResource(owner, ideaId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  const input = resourceCreateSchema.parse(rawInput);
  const safe = safeExternalHref(input.url);
  if (!safe) throw new HttpError(400, 'Resource URL must use http:// or https://.');
  const res = await run(dialectSql(`
    INSERT INTO next_idea_resources (owner_id, idea_id, kind, title, url, collection_name, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_idea_resources (owner_id, idea_id, kind, title, url, collection_name, notes, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, ideaId, input.kind, input.title, safe, input.collection_name, input.notes]);
  await run(dialectSql(
    'UPDATE next_ideas SET updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?',
    'UPDATE next_ideas SET updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND owner_id=$2'
  ), [ideaId, owner]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_resources WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_resources WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { resource: { ...row, id: String(row.id) } };
}

export async function deleteIdeaResource(owner, ideaId, resourceId, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(resourceId))) throw new HttpError(404, 'Resource not found.');
  const res = await run(dialectSql(
    'DELETE FROM next_idea_resources WHERE id=? AND idea_id=? AND owner_id=?',
    'DELETE FROM next_idea_resources WHERE id=$1 AND idea_id=$2 AND owner_id=$3 RETURNING id'
  ), [resourceId, ideaId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Resource not found.');
  return { ok: true };
}

export async function addIdeaRoadmapItem(owner, ideaId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  const input = roadmapCreateSchema.parse(rawInput);
  if (input.linked_task_id) {
    const tRows = await run(dialectSql(
      'SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?',
      'SELECT id FROM next_workspace_tasks WHERE id=$1 AND owner_id=$2'
    ), [input.linked_task_id, owner]);
    if (!tRows.length) throw new HttpError(404, 'Linked task not found.');
  }
  const [maxOrder] = await run(dialectSql(
    'SELECT COALESCE(MAX(sort_order), -1) AS m FROM next_idea_roadmap_items WHERE owner_id=? AND idea_id=?',
    'SELECT COALESCE(MAX(sort_order), -1) AS m FROM next_idea_roadmap_items WHERE owner_id=$1 AND idea_id=$2'
  ), [owner, ideaId]);
  const order = input.sort_order ?? (Number(maxOrder?.m ?? -1) + 1);
  const res = await run(dialectSql(`
    INSERT INTO next_idea_roadmap_items (
      owner_id, idea_id, item_kind, title, description, acceptance_criteria, status, due_date, linked_task_id, sort_order, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_idea_roadmap_items (
      owner_id, idea_id, item_kind, title, description, acceptance_criteria, status, due_date, linked_task_id, sort_order, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, ideaId, input.item_kind, input.title, input.description, input.acceptance_criteria,
    input.status, input.due_date, input.linked_task_id ? String(input.linked_task_id) : null, order
  ]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_roadmap_items WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_roadmap_items WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { item: { ...row, id: String(row.id), due_date: isoDate(row.due_date), linked_task_id: row.linked_task_id ? String(row.linked_task_id) : null, version: Number(row.version) } };
}

export async function updateIdeaRoadmapItem(owner, ideaId, itemId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(itemId))) throw new HttpError(404, 'Roadmap item not found.');
  const input = roadmapUpdateSchema.parse(rawInput);
  const rows = await run(dialectSql(
    'SELECT * FROM next_idea_roadmap_items WHERE id=? AND idea_id=? AND owner_id=?',
    'SELECT * FROM next_idea_roadmap_items WHERE id=$1 AND idea_id=$2 AND owner_id=$3'
  ), [itemId, ideaId, owner]);
  if (!rows.length) throw new HttpError(404, 'Roadmap item not found.');
  const current = rows[0];
  if (Number(current.version) !== input.version) {
    throw new HttpError(409, 'Version conflict on roadmap item.');
  }
  if (input.linked_task_id) {
    const tRows = await run(dialectSql(
      'SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?',
      'SELECT id FROM next_workspace_tasks WHERE id=$1 AND owner_id=$2'
    ), [input.linked_task_id, owner]);
    if (!tRows.length) throw new HttpError(404, 'Linked task not found.');
  }
  const upd = await run(dialectSql(`
    UPDATE next_idea_roadmap_items SET
      item_kind = ?, title = ?, description = ?, acceptance_criteria = ?, status = ?,
      due_date = ?, linked_task_id = ?, sort_order = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND idea_id = ? AND owner_id = ? AND version = ?
  `, `
    UPDATE next_idea_roadmap_items SET
      item_kind = $1, title = $2, description = $3, acceptance_criteria = $4, status = $5,
      due_date = $6, linked_task_id = $7, sort_order = $8, version = version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = $9 AND idea_id = $10 AND owner_id = $11 AND version = $12
    RETURNING id
  `), [
    input.item_kind ?? current.item_kind,
    input.title ?? current.title,
    input.description ?? current.description,
    input.acceptance_criteria ?? current.acceptance_criteria,
    input.status ?? current.status,
    input.due_date === undefined ? isoDate(current.due_date) : input.due_date,
    input.linked_task_id === undefined ? current.linked_task_id : (input.linked_task_id ? String(input.linked_task_id) : null),
    input.sort_order ?? current.sort_order,
    itemId, ideaId, owner, input.version
  ]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_roadmap_items WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_roadmap_items WHERE id=$1 AND owner_id=$2'
  ), [itemId, owner]);
  return { item: { ...row, id: String(row.id), due_date: isoDate(row.due_date), linked_task_id: row.linked_task_id ? String(row.linked_task_id) : null, version: Number(row.version) } };
}

export async function deleteIdeaRoadmapItem(owner, ideaId, itemId, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(itemId))) throw new HttpError(404, 'Roadmap item not found.');
  const res = await run(dialectSql(
    'DELETE FROM next_idea_roadmap_items WHERE id=? AND idea_id=? AND owner_id=?',
    'DELETE FROM next_idea_roadmap_items WHERE id=$1 AND idea_id=$2 AND owner_id=$3 RETURNING id'
  ), [itemId, ideaId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Roadmap item not found.');
  return { ok: true };
}

export async function addIdeaReminder(owner, ideaId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  const input = reminderCreateSchema.parse(rawInput);
  const res = await run(dialectSql(`
    INSERT INTO next_idea_reminders (owner_id, idea_id, title, remind_at, status, notes, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_idea_reminders (owner_id, idea_id, title, remind_at, status, notes, version, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, ideaId, input.title, input.remind_at, input.status, input.notes]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_reminders WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_reminders WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { reminder: { ...row, id: String(row.id), remind_at: isoDate(row.remind_at), version: Number(row.version) } };
}

export async function updateIdeaReminder(owner, ideaId, remId, rawInput, run = query) {
  await ensureIdeaOwned(owner, ideaId);
  const pg = isPg();
  if (!validIdeaId(String(remId))) throw new HttpError(404, 'Reminder not found.');
  const input = reminderUpdateSchema.parse(rawInput);
  const rows = await run(dialectSql(
    'SELECT * FROM next_idea_reminders WHERE id=? AND idea_id=? AND owner_id=?',
    'SELECT * FROM next_idea_reminders WHERE id=$1 AND idea_id=$2 AND owner_id=$3'
  ), [remId, ideaId, owner]);
  if (!rows.length) throw new HttpError(404, 'Reminder not found.');
  const current = rows[0];
  if (Number(current.version) !== input.version) {
    throw new HttpError(409, 'Version conflict on reminder.');
  }
  const upd = await run(dialectSql(`
    UPDATE next_idea_reminders SET
      title = ?, remind_at = ?, status = ?, notes = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND idea_id = ? AND owner_id = ? AND version = ?
  `, `
    UPDATE next_idea_reminders SET
      title = $1, remind_at = $2, status = $3, notes = $4, version = version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = $5 AND idea_id = $6 AND owner_id = $7 AND version = $8
    RETURNING id
  `), [
    input.title ?? current.title,
    input.remind_at ?? isoDate(current.remind_at),
    input.status ?? current.status,
    input.notes ?? current.notes,
    remId, ideaId, owner, input.version
  ]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_idea_reminders WHERE id=? AND owner_id=?',
    'SELECT * FROM next_idea_reminders WHERE id=$1 AND owner_id=$2'
  ), [remId, owner]);
  return { reminder: { ...row, id: String(row.id), remind_at: isoDate(row.remind_at), version: Number(row.version) } };
}

export async function convertIdeaToProjectWorkspace(owner, ideaId, rawInput, withTransaction = transaction) {
  const input = convertIdeaSchema.parse(rawInput);
  const pg = isPg();

  return withTransaction(async connection => {
    const idea = await ensureIdeaOwned(owner, ideaId, connection, true);
    if (Number(idea.version) !== input.version) {
      throw new HttpError(409, 'Version conflict. Refresh the idea before converting.');
    }
    if (idea.converted_workspace_id || idea.stage === 'converted') {
      throw new HttpError(409, 'Duplicate conversion blocked: this idea is already linked to a development project.');
    }
    if (idea.stage === 'archived') {
      throw new HttpError(400, 'Restore an archived idea before converting it to a development project.');
    }

    const researchNotes = researchWorkspaceSchema.parse(parseJson(idea.research_notes, {}));
    const businessResearch = businessResearchSchema.parse(parseJson(idea.business_research, {}));
    const technicalResearch = technicalResearchSchema.parse(parseJson(idea.technical_research, {}));
    const resources = await query(dialectSql(
      'SELECT kind, title, url FROM next_idea_resources WHERE owner_id=? AND idea_id=? ORDER BY id ASC LIMIT 20',
      'SELECT kind, title, url FROM next_idea_resources WHERE owner_id=$1 AND idea_id=$2 ORDER BY id ASC LIMIT 20'
    ), [owner, ideaId], connection);
    const roadmapItems = await query(dialectSql(
      'SELECT * FROM next_idea_roadmap_items WHERE owner_id=? AND idea_id=? ORDER BY sort_order ASC, id ASC',
      'SELECT * FROM next_idea_roadmap_items WHERE owner_id=$1 AND idea_id=$2 ORDER BY sort_order ASC, id ASC'
    ), [owner, ideaId], connection);
    const convRows = await query(dialectSql(
      'SELECT COUNT(*) AS c FROM next_idea_conversations WHERE owner_id=? AND idea_id=?',
      'SELECT COUNT(*) AS c FROM next_idea_conversations WHERE owner_id=$1 AND idea_id=$2'
    ), [owner, ideaId], connection);
    const docRows = await query(dialectSql(
      'SELECT COUNT(*) AS c FROM next_idea_documents WHERE owner_id=? AND idea_id=?',
      'SELECT COUNT(*) AS c FROM next_idea_documents WHERE owner_id=$1 AND idea_id=$2'
    ), [owner, ideaId], connection);

    const projectTitle = (input.title || idea.title).slice(0, 255);
    const goals = [
      idea.problem_statement ? `Problem: ${idea.problem_statement}` : '',
      idea.proposed_solution ? `Solution: ${idea.proposed_solution}` : '',
      idea.business_opportunity ? `Opportunity: ${idea.business_opportunity}` : ''
    ].filter(Boolean).join('\n\n').slice(0, 10000);

    const docsMarkdown = [
      `# ${projectTitle}`,
      '',
      `Source Reference: Idea Vault #${ideaId}`,
      '',
      researchNotes.architecture ? `## Architecture\n${researchNotes.architecture}` : '',
      researchNotes.findings ? `## Key Findings\n${researchNotes.findings}` : '',
      researchNotes.feasibility ? `## Feasibility\n${researchNotes.feasibility}` : '',
      technicalResearch.infrastructure ? `## Infrastructure\n${technicalResearch.infrastructure}` : '',
      businessResearch.business_model ? `## Business Model (Estimates)\n${businessResearch.business_model}` : ''
    ].filter(Boolean).join('\n\n').slice(0, 30000);

    const githubRepo = resources.find(r => r.kind === 'github')?.url || '';
    const resourceLinks = resources.map(r => ({ label: r.title.slice(0, 80), url: r.url }));
    const internalNote = [
      `Converted intentionally from Idea Vault #${ideaId} (${idea.title}).`,
      `Preserved research artifacts: ${Number(convRows[0]?.c || 0)} AI conversation(s), ${Number(docRows[0]?.c || 0)} document(s), ${resources.length} resource(s).`,
      'Public shivpatel.in publication remains disabled (private_draft).',
      input.internal_notes
    ].filter(Boolean).join('\n').slice(0, 10000);

    const wsRes = await query(dialectSql(`
      INSERT INTO next_project_workspaces (
        owner_id, project_id, title, description, goals, category, priority,
        lifecycle_state, readiness_state, repository_url, technologies, internal_notes,
        docs_markdown, resource_links, version, created_at, updated_at
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'private_draft', ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_project_workspaces (
        owner_id, project_id, title, description, goals, category, priority,
        lifecycle_state, readiness_state, repository_url, technologies, internal_notes,
        docs_markdown, resource_links, version, created_at, updated_at
      ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, 'private_draft', $8, $9::jsonb, $10, $11, $12::jsonb, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `), [
      owner,
      projectTitle,
      idea.description || '',
      goals,
      idea.category || '',
      idea.priority || 'normal',
      input.lifecycle_state,
      githubRepo,
      JSON.stringify(technicalResearch.stacks || []),
      internalNote,
      docsMarkdown,
      JSON.stringify(resourceLinks)
    ], connection);

    const workspaceId = insertedId(wsRes, pg);
    let phaseOrder = 0;
    for (const item of roadmapItems) {
      if (item.item_kind === 'phase') {
        await query(dialectSql(`
          INSERT INTO next_project_phases (owner_id, workspace_id, title, description, status, sort_order, version, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
        `, `
          INSERT INTO next_project_phases (owner_id, workspace_id, title, description, status, sort_order, version, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `), [owner, workspaceId, item.title, item.description || '', item.status, phaseOrder++], connection);
      } else if (item.item_kind === 'milestone') {
        const msStatus = item.status === 'completed' ? 'achieved' : 'open';
        const completedExpr = msStatus === 'achieved' ? (pg ? 'CURRENT_TIMESTAMP' : 'UTC_TIMESTAMP()') : 'NULL';
        await query(dialectSql(`
          INSERT INTO next_project_milestones (owner_id, workspace_id, phase_id, title, acceptance_criteria, due_date, status, completed_at, version, created_at, updated_at)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ${completedExpr}, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
        `, `
          INSERT INTO next_project_milestones (owner_id, workspace_id, phase_id, title, acceptance_criteria, due_date, status, completed_at, version, created_at, updated_at)
          VALUES ($1, $2, NULL, $3, $4, $5, $6, ${completedExpr}, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `), [owner, workspaceId, item.title, item.acceptance_criteria || '', isoDate(item.due_date), msStatus], connection);
      }
    }

    await query(dialectSql(
      'INSERT INTO next_project_events (owner_id, workspace_id, event_type, summary, metadata, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
      'INSERT INTO next_project_events (owner_id, workspace_id, event_type, summary, metadata, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)'
    ), [
      owner,
      workspaceId,
      'converted_from_idea',
      `Converted from Idea Vault #${ideaId} as private draft workspace.`,
      JSON.stringify({ idea_id: String(ideaId), public_publish: false })
    ], connection);

    await query(dialectSql(
      'UPDATE next_ideas SET stage=?, converted_workspace_id=?, converted_at=UTC_TIMESTAMP(), version=version+1, updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=? AND version=?',
      'UPDATE next_ideas SET stage=$1, converted_workspace_id=$2, converted_at=CURRENT_TIMESTAMP, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=$3 AND owner_id=$4 AND version=$5'
    ), ['converted', workspaceId, ideaId, owner, input.version], connection);

    await recordIdeaRevision(connection, owner, ideaId, `Converted to private project workspace #${workspaceId}`, {
      stage: 'converted',
      converted_workspace_id: workspaceId
    });

    const [updatedIdea] = await query(dialectSql(
      'SELECT * FROM next_ideas WHERE id=? AND owner_id=?',
      'SELECT * FROM next_ideas WHERE id=$1 AND owner_id=$2'
    ), [ideaId, owner], connection);
    const [workspace] = await query(dialectSql(
      'SELECT * FROM next_project_workspaces WHERE id=? AND owner_id=?',
      'SELECT * FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'
    ), [workspaceId, owner], connection);

    return {
      idea: formatIdea(updatedIdea),
      workspace_id: workspaceId,
      workspace: {
        ...workspace,
        id: String(workspace.id),
        project_id: workspace.project_id ? String(workspace.project_id) : null,
        version: Number(workspace.version)
      }
    };
  });
}
