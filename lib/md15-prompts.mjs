import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { executePlaygroundRun } from './md12-models.mjs';

export const promptCategories = [
  'development',
  'business',
  'research',
  'automation',
  'writing',
  'personal_productivity'
];

export const promptLinkTypes = ['project_workspace', 'idea', 'kb_document', 'automation_workflow'];

export const validPromptId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const optionalPositiveId = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional();
const tagSchema = z.string().trim().min(1).max(40);

export const promptVariableSchema = z.object({
  name: z.string().trim().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,47}$/),
  default_value: z.string().max(1000).default(''),
  description: z.string().max(300).default('')
}).strict();

export const promptCollectionSchema = z.object({
  parent_id: optionalPositiveId,
  name: z.string().trim().min(1).max(120),
  category: z.enum(promptCategories).default('development'),
  description: z.string().trim().max(1000).default('')
}).strict();

export const promptCreateSchema = z.object({
  collection_id: optionalPositiveId,
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(2000).default(''),
  content: z.string().trim().min(1).max(100000),
  category: z.enum(promptCategories).default('development'),
  tags: z.array(tagSchema).max(20).default([]),
  target_model_id: optionalPositiveId,
  target_model_name: z.string().trim().max(160).default(''),
  intended_use: z.string().trim().max(500).default(''),
  variables: z.array(promptVariableSchema).max(30).optional(),
  is_favorite: z.boolean().default(false)
}).strict();

export const promptUpdateSchema = z.object({
  collection_id: optionalPositiveId,
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(2000).optional(),
  content: z.string().trim().min(1).max(100000).optional(),
  category: z.enum(promptCategories).optional(),
  tags: z.array(tagSchema).max(20).optional(),
  target_model_id: optionalPositiveId,
  target_model_name: z.string().trim().max(160).optional(),
  intended_use: z.string().trim().max(500).optional(),
  variables: z.array(promptVariableSchema).max(30).optional(),
  is_favorite: z.boolean().optional(),
  revision_summary: z.string().trim().max(255).optional(),
  version: z.number().int().positive()
}).strict();

export const promptRestoreSchema = z.object({
  revision_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]),
  version: z.number().int().positive()
}).strict();

export const promptEvaluationSchema = z.object({
  model_id: optionalPositiveId,
  run_id: optionalPositiveId,
  rendered_input: z.string().trim().min(1).max(20000),
  variables_used: z.record(z.string().max(64), z.string().max(4000)).default({}),
  output_text: z.string().max(50000).default(''),
  rating: z.number().int().min(1).max(5).nullable().default(null),
  notes: z.string().trim().max(1000).default('')
}).strict();

export const promptLinkSchema = z.object({
  target_type: z.enum(promptLinkTypes),
  target_id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._:-]+$/),
  relation_label: z.string().trim().min(1).max(80).default('used_in')
}).strict();

export const promptTestRunSchema = z.object({
  model_id: optionalPositiveId,
  variables: z.record(z.string().max(64), z.string().max(4000)).default({}),
  temperature: z.number().min(0).max(2).default(0.3),
  max_tokens: z.number().int().min(1).max(2048).default(256),
  execute_runtime: z.boolean().default(false)
}).strict();

export const promptImportSchema = z.object({
  collection_name: z.string().trim().max(120).optional(),
  prompts: z.array(z.object({
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().max(2000).default(''),
    content: z.string().trim().min(1).max(100000),
    category: z.enum(promptCategories).default('development'),
    tags: z.array(tagSchema).max(20).default([]),
    intended_use: z.string().trim().max(500).default('')
  }).strict()).min(1).max(50)
}).strict();

export function extractTemplateVariables(content) {
  const found = [];
  const seen = new Set();
  const re = /\{\{([a-zA-Z_][a-zA-Z0-9_]{0,47})\}\}/g;
  for (const m of String(content || '').matchAll(re)) {
    const name = m[1];
    if (!seen.has(name)) {
      seen.add(name);
      found.push({ name, default_value: '', description: '' });
    }
  }
  return found;
}

// Pure literal substitution only; never executes scripts, templates, or expressions
export function renderPromptTemplate(content, values = {}) {
  const safeValues = (values && typeof values === 'object' && !Array.isArray(values)) ? values : {};
  return String(content || '').replace(/\{\{([a-zA-Z_][a-zA-Z0-9_]{0,47})\}\}/g, (full, key) => {
    if (Object.hasOwn(safeValues, key) && safeValues[key] !== undefined && safeValues[key] !== null) {
      return String(safeValues[key]);
    }
    return full;
  });
}

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

function formatPrompt(row) {
  const tags = parseJson(row.tags, []);
  const variables = parseJson(row.variables, []);
  return {
    id: String(row.id),
    collection_id: row.collection_id ? String(row.collection_id) : null,
    collection_name: row.collection_name || '',
    title: row.title,
    description: row.description,
    content: row.content,
    category: row.category,
    tags: Array.isArray(tags) ? tags : [],
    target_model_id: row.target_model_id ? String(row.target_model_id) : null,
    target_model_name: row.target_model_name || '',
    intended_use: row.intended_use,
    variables: Array.isArray(variables) ? variables : [],
    is_favorite: Boolean(row.is_favorite),
    current_version: Number(row.current_version),
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function ensurePromptOwned(owner, promptId, connection = null, forUpdate = false, run = query) {
  if (!validPromptId(String(promptId))) throw new HttpError(404, 'Prompt not found.');
  const rows = await run(
    `SELECT * FROM next_prompts WHERE id=? AND owner_id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [promptId, owner],
    connection || undefined
  );
  if (!rows.length) throw new HttpError(404, 'Prompt not found.');
  return rows[0];
}

async function recordPromptRevision(connection, owner, promptId, versionNum, summary, title, content, variables) {
  await query(`
    INSERT INTO next_prompt_revisions (
      owner_id, prompt_id, version_num, summary, title_snapshot, content_snapshot, variables_snapshot, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, [owner, promptId, versionNum, summary.slice(0, 255), title.slice(0, 255), content, JSON.stringify(variables)], connection);
}

export async function getPromptOverview(owner, run = query) {
  const [counts] = await run(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(is_favorite = 1), 0) AS favorites,
      COALESCE(SUM(category = 'development'), 0) AS development,
      COALESCE(SUM(category = 'research'), 0) AS research,
      COALESCE(SUM(category = 'automation'), 0) AS automation
    FROM next_prompts WHERE owner_id = ?
  `, [owner]);
  const [colCount] = await run('SELECT COUNT(*) AS count FROM next_prompt_collections WHERE owner_id=?', [owner]);
  const recent = await run('SELECT p.*, c.name AS collection_name FROM next_prompts p LEFT JOIN next_prompt_collections c ON c.id=p.collection_id AND c.owner_id=p.owner_id WHERE p.owner_id=? ORDER BY p.updated_at DESC, p.id DESC LIMIT 6', [owner]);

  return {
    metrics: {
      total: Number(counts?.total || 0),
      favorites: Number(counts?.favorites || 0),
      collections: Number(colCount?.count || 0),
      development: Number(counts?.development || 0),
      research: Number(counts?.research || 0),
      automation: Number(counts?.automation || 0)
    },
    recent: recent.map(formatPrompt)
  };
}

export async function listPromptCollections(owner, run = query) {
  const rows = await run(`
    SELECT c.*,
      (SELECT COUNT(*) FROM next_prompts p WHERE p.owner_id = c.owner_id AND p.collection_id = c.id) AS prompt_count
    FROM next_prompt_collections c WHERE c.owner_id=? ORDER BY c.name ASC
  `, [owner]);
  return {
    data: rows.map(r => ({
      ...r,
      id: String(r.id),
      parent_id: r.parent_id ? String(r.parent_id) : null,
      prompt_count: Number(r.prompt_count || 0)
    }))
  };
}

export async function createPromptCollection(owner, rawInput, run = query) {
  const input = promptCollectionSchema.parse(rawInput);
  const res = await run(`
    INSERT INTO next_prompt_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, [owner, input.parent_id ? String(input.parent_id) : null, input.name, input.category, input.description]);
  const [row] = await run('SELECT * FROM next_prompt_collections WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { collection: { ...row, id: String(row.id), prompt_count: 0 } };
}

export async function listPrompts(owner, url, run = query) {
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const category = (sp.get('category') || '').trim();
  const collectionId = (sp.get('collection_id') || '').trim();
  const favorite = sp.get('favorite') === '1';
  const tag = (sp.get('tag') || '').trim().slice(0, 40);
  const page = Math.max(1, Math.min(200, Number(sp.get('page')) || 1));
  const limit = Math.max(1, Math.min(50, Number(sp.get('limit')) || 20));
  const offset = (page - 1) * limit;

  const where = ['p.owner_id = ?'];
  const params = [owner];
  if (category && category !== 'all') {
    if (!promptCategories.includes(category)) throw new HttpError(400, 'Invalid category filter.');
    where.push('p.category = ?');
    params.push(category);
  }
  if (collectionId && collectionId !== 'all') {
    if (!validPromptId(collectionId)) throw new HttpError(400, 'Invalid collection filter.');
    where.push('p.collection_id = ?');
    params.push(collectionId);
  }
  if (favorite) where.push('p.is_favorite = 1');
  if (tag) {
    where.push('JSON_CONTAINS(COALESCE(p.tags, JSON_ARRAY()), JSON_QUOTE(?))');
    params.push(tag);
  }
  if (search) {
    const pat = `%${search}%`;
    where.push('(p.title LIKE ? OR p.description LIKE ? OR p.content LIKE ? OR p.intended_use LIKE ?)');
    params.push(pat, pat, pat, pat);
  }

  const sqlWhere = where.join(' AND ');
  const [cnt] = await run(`SELECT COUNT(*) AS count FROM next_prompts p WHERE ${sqlWhere}`, params);
  const rows = await run(`
    SELECT p.*, c.name AS collection_name
    FROM next_prompts p
    LEFT JOIN next_prompt_collections c ON c.id = p.collection_id AND c.owner_id = p.owner_id
    WHERE ${sqlWhere}
    ORDER BY p.is_favorite DESC, p.updated_at DESC, p.id DESC
    LIMIT ${limit} OFFSET ${offset}
  `, params);

  return { data: rows.map(formatPrompt), count: Number(cnt?.count || 0), page, limit };
}

export async function getPromptDetail(owner, promptId, run = query) {
  const row = await ensurePromptOwned(owner, promptId, null, false, run);
  const [revisions, evaluations, links, models, workspaces, ideas, docs] = await Promise.all([
    run('SELECT id, version_num, summary, title_snapshot, content_snapshot, variables_snapshot, created_at FROM next_prompt_revisions WHERE owner_id=? AND prompt_id=? ORDER BY version_num DESC LIMIT 30', [owner, promptId]),
    run('SELECT e.*, m.name AS model_name FROM next_prompt_evaluations e LEFT JOIN next_ai_models m ON m.id=e.model_id AND m.owner_id=e.owner_id WHERE e.owner_id=? AND e.prompt_id=? ORDER BY e.id DESC LIMIT 30', [owner, promptId]),
    run('SELECT * FROM next_prompt_links WHERE owner_id=? AND prompt_id=? ORDER BY id DESC', [owner, promptId]),
    run('SELECT id, name, runtime_id, availability FROM next_ai_models WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => []),
    run('SELECT id, title FROM next_project_workspaces WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => []),
    run('SELECT id, title FROM next_ideas WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => []),
    run('SELECT id, title FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => [])
  ]);

  return {
    prompt: formatPrompt(row),
    revisions: revisions.map(r => ({ ...r, id: String(r.id), version_num: Number(r.version_num), variables_snapshot: parseJson(r.variables_snapshot, []) })),
    evaluations: evaluations.map(e => ({ ...e, id: String(e.id), model_id: e.model_id ? String(e.model_id) : null, variables_used: parseJson(e.variables_used, {}) })),
    links: links.map(l => ({ ...l, id: String(l.id) })),
    available_models: models.map(m => ({ ...m, id: String(m.id), runtime_id: m.runtime_id ? String(m.runtime_id) : null })),
    available_targets: {
      project_workspaces: workspaces.map(w => ({ id: String(w.id), title: w.title })),
      ideas: ideas.map(i => ({ id: String(i.id), title: i.title })),
      kb_documents: docs.map(d => ({ id: String(d.id), title: d.title }))
    }
  };
}

export async function createPrompt(owner, rawInput, withTransaction = transaction) {
  const input = promptCreateSchema.parse(rawInput);
  const extractedVars = extractTemplateVariables(input.content);
  const vars = input.variables?.length ? input.variables : extractedVars;

  const created = await withTransaction(async connection => {
    const res = await query(`
      INSERT INTO next_prompts (
        owner_id, collection_id, title, description, content, category, tags,
        target_model_id, target_model_name, intended_use, variables, is_favorite,
        current_version, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, [
      owner,
      input.collection_id ? String(input.collection_id) : null,
      input.title, input.description, input.content, input.category,
      JSON.stringify(input.tags),
      input.target_model_id ? String(input.target_model_id) : null,
      input.target_model_name, input.intended_use, JSON.stringify(vars),
      input.is_favorite ? 1 : 0
    ], connection);

    const promptId = String(res.insertId);
    await recordPromptRevision(connection, owner, promptId, 1, 'Initial prompt created', input.title, input.content, vars);
    const [row] = await query('SELECT * FROM next_prompts WHERE id=? AND owner_id=?', [promptId, owner], connection);
    return formatPrompt(row);
  });

  return { prompt: created };
}

export async function updatePrompt(owner, promptId, rawInput, withTransaction = transaction) {
  const input = promptUpdateSchema.parse(rawInput);

  const updated = await withTransaction(async connection => {
    const current = await ensurePromptOwned(owner, promptId, connection, true);
    if (Number(current.version) !== input.version) {
      throw new HttpError(409, 'Version conflict. Refresh prompt before saving.');
    }

    const nextTitle = input.title ?? current.title;
    const nextContent = input.content ?? current.content;
    const nextVars = input.variables !== undefined
      ? input.variables
      : (input.content !== undefined ? extractTemplateVariables(nextContent) : parseJson(current.variables, []));
    const nextVer = Number(current.version) + 1;
    const nextCurVer = input.content !== undefined || input.title !== undefined
      ? Number(current.current_version) + 1
      : Number(current.current_version);

    await query(`
      UPDATE next_prompts SET
        collection_id = ?, title = ?, description = ?, content = ?, category = ?, tags = ?,
        target_model_id = ?, target_model_name = ?, intended_use = ?, variables = ?, is_favorite = ?,
        current_version = ?, version = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND version = ?
    `, [
      input.collection_id === undefined ? current.collection_id : (input.collection_id ? String(input.collection_id) : null),
      nextTitle,
      input.description ?? current.description,
      nextContent,
      input.category ?? current.category,
      JSON.stringify(input.tags ?? parseJson(current.tags, [])),
      input.target_model_id === undefined ? current.target_model_id : (input.target_model_id ? String(input.target_model_id) : null),
      input.target_model_name ?? current.target_model_name,
      input.intended_use ?? current.intended_use,
      JSON.stringify(nextVars),
      input.is_favorite === undefined ? current.is_favorite : (input.is_favorite ? 1 : 0),
      nextCurVer,
      nextVer,
      promptId, owner, input.version
    ], connection);

    if (input.content !== undefined || input.title !== undefined) {
      await recordPromptRevision(
        connection, owner, promptId, nextCurVer,
        input.revision_summary || 'Edited prompt template',
        nextTitle, nextContent, nextVars
      );
    }

    const [row] = await query('SELECT * FROM next_prompts WHERE id=? AND owner_id=?', [promptId, owner], connection);
    return formatPrompt(row);
  });

  return { prompt: updated };
}

export async function restorePromptRevision(owner, promptId, rawInput, withTransaction = transaction) {
  const input = promptRestoreSchema.parse(rawInput);

  const restored = await withTransaction(async connection => {
    const current = await ensurePromptOwned(owner, promptId, connection, true);
    if (Number(current.version) !== input.version) {
      throw new HttpError(409, 'Version conflict before restoring prompt.');
    }
    const revRows = await query(
      'SELECT * FROM next_prompt_revisions WHERE id=? AND prompt_id=? AND owner_id=?',
      [String(input.revision_id), promptId, owner],
      connection
    );
    if (!revRows.length) throw new HttpError(404, 'Revision not found.');
    const rev = revRows[0];
    const vars = parseJson(rev.variables_snapshot, []);
    const nextVer = Number(current.version) + 1;
    const nextCurVer = Number(current.current_version) + 1;

    await query(`
      UPDATE next_prompts SET
        title = ?, content = ?, variables = ?, current_version = ?, version = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND version = ?
    `, [rev.title_snapshot, rev.content_snapshot, JSON.stringify(vars), nextCurVer, nextVer, promptId, owner, input.version], connection);

    await recordPromptRevision(
      connection, owner, promptId, nextCurVer,
      `Restored snapshot from v${rev.version_num}`,
      rev.title_snapshot, rev.content_snapshot, vars
    );
    const [row] = await query('SELECT * FROM next_prompts WHERE id=? AND owner_id=?', [promptId, owner], connection);
    return formatPrompt(row);
  });

  return { prompt: restored };
}

export async function savePromptEvaluation(owner, promptId, rawInput, run = query) {
  await ensurePromptOwned(owner, promptId, null, false, run);
  const input = promptEvaluationSchema.parse(rawInput);
  const res = await run(`
    INSERT INTO next_prompt_evaluations (
      owner_id, prompt_id, model_id, run_id, rendered_input, variables_used, output_text, rating, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, [
    owner, promptId, input.model_id ? String(input.model_id) : null, input.run_id ? String(input.run_id) : null,
    input.rendered_input, JSON.stringify(input.variables_used), input.output_text, input.rating, input.notes
  ]);
  const [row] = await run('SELECT * FROM next_prompt_evaluations WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { evaluation: { ...row, id: String(row.id) } };
}

export async function testPromptTemplate(owner, promptId, rawInput, deps = {}) {
  const run = deps.run || query;
  const promptRow = await ensurePromptOwned(owner, promptId, null, false, run);
  const input = promptTestRunSchema.parse(rawInput);
  const rendered = renderPromptTemplate(promptRow.content, input.variables);

  if (!input.execute_runtime) {
    return {
      rendered_input: rendered,
      variables_applied: input.variables,
      executed: false,
      note: 'Safe literal variable substitution previewed. Enable execute_runtime with a configured local MD-12 model runtime to run inference.'
    };
  }

  const targetModelId = input.model_id || promptRow.target_model_id;
  if (!targetModelId) {
    throw new HttpError(400, 'Select an MD-12 model with a configured local runtime first.');
  }

  const execRes = await executePlaygroundRun(
    owner,
    {
      model_id: String(targetModelId),
      prompt_id: promptId,
      prompt_text: rendered,
      temperature: input.temperature,
      max_tokens: input.max_tokens,
      top_p: 0.9,
      stream: Boolean(deps.onDelta)
    },
    deps
  );

  await savePromptEvaluation(owner, promptId, {
    model_id: String(targetModelId),
    run_id: execRes.run.id,
    rendered_input: rendered,
    variables_used: input.variables,
    output_text: execRes.run.response_text,
    rating: null,
    notes: 'Executed via MD-12 configured runtime'
  }, run);

  return {
    rendered_input: rendered,
    variables_applied: input.variables,
    executed: true,
    run: execRes.run
  };
}

export async function addPromptLink(owner, promptId, rawInput, run = query) {
  await ensurePromptOwned(owner, promptId, null, false, run);
  const input = promptLinkSchema.parse(rawInput);
  if (input.target_type === 'idea') {
    const r = await run('SELECT id FROM next_ideas WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced idea not found.');
  } else if (input.target_type === 'project_workspace') {
    const r = await run('SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced project workspace not found.');
  } else if (input.target_type === 'kb_document') {
    const r = await run('SELECT id FROM next_kb_documents WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced knowledge document not found.');
  }

  await run(`
    INSERT INTO next_prompt_links (owner_id, prompt_id, target_type, target_id, relation_label, created_at)
    VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE relation_label = VALUES(relation_label)
  `, [owner, promptId, input.target_type, input.target_id, input.relation_label]);
  const links = await run('SELECT * FROM next_prompt_links WHERE owner_id=? AND prompt_id=? ORDER BY id DESC', [owner, promptId]);
  return { links: links.map(l => ({ ...l, id: String(l.id) })) };
}

export async function exportPromptBundle(owner, run = query) {
  const [collections, prompts] = await Promise.all([
    run('SELECT id, parent_id, name, category, description FROM next_prompt_collections WHERE owner_id=? ORDER BY id ASC LIMIT 200', [owner]),
    run('SELECT id, collection_id, title, description, content, category, tags, target_model_name, intended_use, variables, is_favorite, current_version FROM next_prompts WHERE owner_id=? ORDER BY id ASC LIMIT 500', [owner])
  ]);
  return {
    exported_at: new Date().toISOString(),
    scope: 'owner_private_prompt_library',
    collections: collections.map(c => ({ ...c, id: String(c.id), parent_id: c.parent_id ? String(c.parent_id) : null })),
    prompts: prompts.map(p => ({ ...p, id: String(p.id), tags: parseJson(p.tags, []), variables: parseJson(p.variables, []), is_favorite: Boolean(p.is_favorite) }))
  };
}

export async function importPromptBundle(owner, rawInput, withTransaction = transaction) {
  const input = promptImportSchema.parse(rawInput);
  return withTransaction(async connection => {
    let collectionId = null;
    if (input.collection_name) {
      const existing = await query('SELECT id FROM next_prompt_collections WHERE owner_id=? AND parent_id IS NULL AND name=?', [owner, input.collection_name], connection);
      if (existing.length) {
        collectionId = String(existing[0].id);
      } else {
        const res = await query(
          "INSERT INTO next_prompt_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at) VALUES (?, NULL, ?, 'development', 'Imported prompts', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
          [owner, input.collection_name], connection
        );
        collectionId = String(res.insertId);
      }
    }

    const ids = [];
    for (const p of input.prompts) {
      const vars = extractTemplateVariables(p.content);
      const res = await query(`
        INSERT INTO next_prompts (
          owner_id, collection_id, title, description, content, category, tags,
          target_model_name, intended_use, variables, is_favorite, current_version, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `, [owner, collectionId, p.title, p.description, p.content, p.category, JSON.stringify(p.tags), p.intended_use, JSON.stringify(vars)], connection);
      const pid = String(res.insertId);
      ids.push(pid);
      await recordPromptRevision(connection, owner, pid, 1, 'Imported from validated prompt bundle', p.title, p.content, vars);
    }
    return { imported_count: ids.length, prompt_ids: ids };
  });
}
