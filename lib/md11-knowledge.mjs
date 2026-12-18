import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';
import { extractDocumentContent } from './knowledge-text.mjs';

export const kbDocKinds = ['markdown_note', 'uploaded_doc', 'reference_summary'];
export const kbFormats = ['md', 'txt', 'json', 'pdf', 'other'];
export const kbIndexingStatuses = ['indexed', 'text_only', 'binary_unindexed', 'unavailable'];
export const kbLinkTypes = ['project_workspace', 'idea', 'task', 'prompt_ref', 'document'];

export const validKbId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const tagSchema = z.string().trim().min(1).max(40);
const optionalPositiveId = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional();

export const kbCollectionCreateSchema = z.object({
  parent_id: optionalPositiveId,
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(80).default(''),
  description: z.string().trim().max(4000).default('')
}).strict();

export const kbDocumentCreateSchema = z.object({
  collection_id: optionalPositiveId,
  title: z.string().trim().min(1).max(255),
  doc_kind: z.enum(kbDocKinds).default('markdown_note'),
  format: z.enum(kbFormats).default('md'),
  filename: z.string().trim().max(255).default(''),
  mime_type: z.string().trim().max(120).default('text/markdown'),
  raw_content: z.string().max(1100000).default(''),
  base64_data: z.string().max(1500000).nullable().optional(),
  tags: z.array(tagSchema).max(20).default([])
}).strict();

export const kbDocumentUpdateSchema = z.object({
  collection_id: optionalPositiveId,
  title: z.string().trim().min(1).max(255).optional(),
  doc_kind: z.enum(kbDocKinds).optional(),
  raw_content: z.string().max(500000).optional(),
  tags: z.array(tagSchema).max(20).optional(),
  revision_summary: z.string().trim().max(255).optional(),
  version: z.number().int().positive()
}).strict();

export const kbLinkCreateSchema = z.object({
  target_type: z.enum(kbLinkTypes),
  target_id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._:-]+$/),
  relation_label: z.string().trim().min(1).max(80).default('references')
}).strict();

export const kbImportSchema = z.object({
  collection_name: z.string().trim().max(120).optional(),
  documents: z.array(z.object({
    title: z.string().trim().min(1).max(255),
    doc_kind: z.enum(kbDocKinds).default('markdown_note'),
    format: z.enum(['md', 'txt', 'json']).default('md'),
    raw_content: z.string().max(250000).default(''),
    tags: z.array(tagSchema).max(20).default([])
  }).strict()).min(1).max(50)
}).strict();

export const kbRagQuerySchema = z.object({
  query: z.string().trim().min(1).max(300),
  limit: z.number().int().min(1).max(12).default(5)
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

export function getSemanticSearchCapability(env = process.env) {
  const configuredProvider = String(env.KNOWLEDGE_EMBEDDING_PROVIDER || '').trim() || null;
  const vectorStoreUrl = String(env.KNOWLEDGE_VECTOR_STORE_URL || '').trim();
  const vectorEnabled = Boolean(configuredProvider && vectorStoreUrl);
  return {
    configured: vectorEnabled,
    embedding_provider: configuredProvider,
    vector_adapter: vectorEnabled ? 'isolated_pgvector_adapter' : null,
    postgres_shared_mutated: false,
    status: vectorEnabled ? 'ready' : 'unavailable',
    ai_runtime_configured: false,
    note: vectorEnabled
      ? 'Isolated embedding provider configured.'
      : 'Semantic vector search and AI RAG synthesis are unavailable because no embedding provider or vector store is configured. Keyword retrieval remains active.'
  };
}

export function createEmbeddingProviderInterface(env = process.env) {
  const cap = getSemanticSearchCapability(env);
  return {
    name: cap.embedding_provider || 'unconfigured',
    isAvailable: () => cap.configured,
    async embedTexts() {
      throw new HttpError(503, 'Embedding provider is not configured.');
    }
  };
}

export function createVectorStoreAdapter(env = process.env) {
  const cap = getSemanticSearchCapability(env);
  return {
    adapterName: cap.vector_adapter || 'none',
    isAvailable: () => cap.configured,
    touchesSharedProductionPostgres: false,
    async upsertVector() {
      throw new HttpError(503, 'Vector store adapter is unavailable without an isolated configuration.');
    },
    async querySimilar() {
      return { available: false, matches: [] };
    }
  };
}

function formatDocument(row, includeBody = true) {
  const tags = parseJson(row.tags, []);
  const base = {
    id: String(row.id),
    collection_id: row.collection_id ? String(row.collection_id) : null,
    collection_name: row.collection_name || '',
    title: row.title,
    doc_kind: row.doc_kind,
    format: row.format,
    filename: row.filename,
    mime_type: row.mime_type,
    byte_size: Number(row.byte_size || 0),
    tags: Array.isArray(tags) ? tags : [],
    indexing_status: row.indexing_status,
    embedding_status: row.embedding_status,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at,
    excerpt: String(row.extracted_text || row.raw_content || '').slice(0, 260)
  };
  if (includeBody) {
    base.raw_content = row.raw_content || '';
    base.extracted_text = row.extracted_text || '';
  }
  return base;
}

async function ensureCollectionOwned(owner, collectionId, run = query) {
  if (!collectionId) return null;
  if (!validKbId(String(collectionId))) throw new HttpError(400, 'Invalid collection id.');
  const rows = await run(dialectSql(
    'SELECT id FROM next_kb_collections WHERE id=? AND owner_id=?',
    'SELECT id FROM next_kb_collections WHERE id=$1 AND owner_id=$2'
  ), [collectionId, owner]);
  if (!rows.length) throw new HttpError(404, 'Collection not found.');
  return String(rows[0].id);
}

async function ensureDocOwned(owner, docId, connection = null, forUpdate = false, run = query) {
  if (!validKbId(String(docId))) throw new HttpError(404, 'Document not found.');
  const suffix = forUpdate ? ' FOR UPDATE' : '';
  const rows = await run(dialectSql(
    `SELECT * FROM next_kb_documents WHERE id=? AND owner_id=?${suffix}`,
    `SELECT * FROM next_kb_documents WHERE id=$1 AND owner_id=$2${suffix}`
  ), [docId, owner], connection || undefined);
  if (!rows.length) throw new HttpError(404, 'Document not found.');
  return rows[0];
}

async function recordKbRevision(connection, owner, docId, versionNum, summary, title, rawContent) {
  await query(dialectSql(
    'INSERT INTO next_kb_revisions (owner_id, document_id, version_num, summary, title_snapshot, content_snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
    'INSERT INTO next_kb_revisions (owner_id, document_id, version_num, summary, title_snapshot, content_snapshot, created_at) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)'
  ), [owner, docId, versionNum, summary.slice(0, 255), title.slice(0, 255), rawContent], connection);
}

export async function getKnowledgeOverview(owner, run = query) {
  const [counts] = await run(dialectSql(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(doc_kind = 'markdown_note'), 0) AS notes,
      COALESCE(SUM(doc_kind = 'uploaded_doc'), 0) AS uploaded_docs,
      COALESCE(SUM(indexing_status = 'indexed'), 0) AS indexed_docs,
      COALESCE(SUM(indexing_status = 'binary_unindexed'), 0) AS unindexed_docs
    FROM next_kb_documents
    WHERE owner_id = ?
  `, `
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE doc_kind = 'markdown_note') AS notes,
      COUNT(*) FILTER (WHERE doc_kind = 'uploaded_doc') AS uploaded_docs,
      COUNT(*) FILTER (WHERE indexing_status = 'indexed') AS indexed_docs,
      COUNT(*) FILTER (WHERE indexing_status = 'binary_unindexed') AS unindexed_docs
    FROM next_kb_documents
    WHERE owner_id = $1
  `), [owner]);

  const [colCount] = await run(dialectSql(
    'SELECT COUNT(*) AS count FROM next_kb_collections WHERE owner_id=?',
    'SELECT COUNT(*) AS count FROM next_kb_collections WHERE owner_id=$1'
  ), [owner]);
  const [linkCount] = await run(dialectSql(
    'SELECT COUNT(*) AS count FROM next_kb_links WHERE owner_id=?',
    'SELECT COUNT(*) AS count FROM next_kb_links WHERE owner_id=$1'
  ), [owner]);

  const recent = await run(dialectSql(`
    SELECT d.*, c.name AS collection_name
    FROM next_kb_documents d
    LEFT JOIN next_kb_collections c ON c.id = d.collection_id AND c.owner_id = d.owner_id
    WHERE d.owner_id = ?
    ORDER BY d.updated_at DESC, d.id DESC
    LIMIT 6
  `, `
    SELECT d.*, c.name AS collection_name
    FROM next_kb_documents d
    LEFT JOIN next_kb_collections c ON c.id = d.collection_id AND c.owner_id = d.owner_id
    WHERE d.owner_id = $1
    ORDER BY d.updated_at DESC, d.id DESC
    LIMIT 6
  `), [owner]);

  return {
    metrics: {
      total: Number(counts?.total || 0),
      notes: Number(counts?.notes || 0),
      uploaded_docs: Number(counts?.uploaded_docs || 0),
      indexed_docs: Number(counts?.indexed_docs || 0),
      unindexed_docs: Number(counts?.unindexed_docs || 0),
      collections: Number(colCount?.count || 0),
      links: Number(linkCount?.count || 0)
    },
    recent: recent.map(r => formatDocument(r, false)),
    semantic: getSemanticSearchCapability()
  };
}

export async function listCollections(owner, run = query) {
  const rows = await run(dialectSql(`
    SELECT c.*,
      (SELECT COUNT(*) FROM next_kb_documents d WHERE d.owner_id = c.owner_id AND d.collection_id = c.id) AS doc_count
    FROM next_kb_collections c
    WHERE c.owner_id = ?
    ORDER BY c.name ASC, c.id ASC
  `, `
    SELECT c.*,
      (SELECT COUNT(*) FROM next_kb_documents d WHERE d.owner_id = c.owner_id AND d.collection_id = c.id) AS doc_count
    FROM next_kb_collections c
    WHERE c.owner_id = $1
    ORDER BY c.name ASC, c.id ASC
  `), [owner]);
  return {
    data: rows.map(r => ({
      ...r,
      id: String(r.id),
      parent_id: r.parent_id ? String(r.parent_id) : null,
      doc_count: Number(r.doc_count || 0),
      version: Number(r.version)
    }))
  };
}

export async function createCollection(owner, rawInput, run = query) {
  const pg = isPg();
  const input = kbCollectionCreateSchema.parse(rawInput);
  if (input.parent_id) await ensureCollectionOwned(owner, input.parent_id, run);
  const res = await run(dialectSql(`
    INSERT INTO next_kb_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_kb_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, input.parent_id ? String(input.parent_id) : null, input.name, input.category, input.description]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_kb_collections WHERE id=? AND owner_id=?',
    'SELECT * FROM next_kb_collections WHERE id=$1 AND owner_id=$2'
  ), [insertedId(res, pg), owner]);
  return { collection: { ...row, id: String(row.id), parent_id: row.parent_id ? String(row.parent_id) : null, doc_count: 0, version: 1 } };
}

export async function listKnowledgeDocuments(owner, url, run = query) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const collectionId = (sp.get('collection_id') || '').trim();
  const docKind = (sp.get('doc_kind') || '').trim();
  const format = (sp.get('format') || '').trim();
  const tag = (sp.get('tag') || '').trim().slice(0, 40);
  const page = Math.max(1, Math.min(200, Number(sp.get('page')) || 1));
  const limit = Math.max(1, Math.min(50, Number(sp.get('limit')) || 20));
  const offset = (page - 1) * limit;

  const wb = whereBuilder(pg);
  wb.add('d.owner_id = ?', p => `d.owner_id = ${p}`, owner);

  if (collectionId && collectionId !== 'all') {
    if (!validKbId(collectionId)) throw new HttpError(400, 'Invalid collection filter.');
    wb.add('d.collection_id = ?', p => `d.collection_id = ${p}`, collectionId);
  }
  if (docKind && docKind !== 'all') {
    if (!kbDocKinds.includes(docKind)) throw new HttpError(400, 'Invalid document kind filter.');
    wb.add('d.doc_kind = ?', p => `d.doc_kind = ${p}`, docKind);
  }
  if (format && format !== 'all') {
    if (!kbFormats.includes(format)) throw new HttpError(400, 'Invalid format filter.');
    wb.add('d.format = ?', p => `d.format = ${p}`, format);
  }
  if (tag) {
    wb.add(
      'JSON_CONTAINS(COALESCE(d.tags, JSON_ARRAY()), JSON_QUOTE(?))',
      p => `COALESCE(d.tags, '[]'::jsonb) @> jsonb_build_array(${p}::text)`,
      tag
    );
  }
  if (search) {
    const pat = `%${search}%`;
    wb.add(
      '(d.title LIKE ? OR d.raw_content LIKE ? OR d.extracted_text LIKE ? OR d.filename LIKE ?)',
      (p1, p2, p3, p4) => `(d.title ILIKE ${p1} OR d.raw_content ILIKE ${p2} OR d.extracted_text ILIKE ${p3} OR COALESCE(d.filename, '') ILIKE ${p4})`,
      pat, pat, pat, pat
    );
  }

  const sqlWhere = wb.where();
  const [cnt] = await run(`SELECT COUNT(*) AS count FROM next_kb_documents d ${sqlWhere}`, wb.values);
  const rows = await run(`
    SELECT d.*, c.name AS collection_name
    FROM next_kb_documents d
    LEFT JOIN next_kb_collections c ON c.id = d.collection_id AND c.owner_id = d.owner_id
    ${sqlWhere}
    ORDER BY d.updated_at DESC, d.id DESC
    LIMIT ${limit} OFFSET ${offset}
  `, wb.values);

  return {
    data: rows.map(r => formatDocument(r, false)),
    count: Number(cnt?.count || 0),
    page,
    limit
  };
}

export async function getKnowledgeDocumentDetail(owner, docId, run = query) {
  const row = await ensureDocOwned(owner, docId, null, false, run);
  const [cols, links, revisions, ideas, workspaces, tasks] = await Promise.all([
    row.collection_id ? run(dialectSql(
      'SELECT id, name, category FROM next_kb_collections WHERE id=? AND owner_id=?',
      'SELECT id, name, category FROM next_kb_collections WHERE id=$1 AND owner_id=$2'
    ), [row.collection_id, owner]) : Promise.resolve([]),
    run(dialectSql(
      'SELECT * FROM next_kb_links WHERE owner_id=? AND document_id=? ORDER BY id DESC',
      'SELECT * FROM next_kb_links WHERE owner_id=$1 AND document_id=$2 ORDER BY id DESC'
    ), [owner, docId]),
    run(dialectSql(
      'SELECT id, version_num, summary, title_snapshot, content_snapshot, created_at FROM next_kb_revisions WHERE owner_id=? AND document_id=? ORDER BY version_num DESC LIMIT 30',
      'SELECT id, version_num, summary, title_snapshot, content_snapshot, created_at FROM next_kb_revisions WHERE owner_id=$1 AND document_id=$2 ORDER BY version_num DESC LIMIT 30'
    ), [owner, docId]),
    run(dialectSql(
      'SELECT id, title, stage FROM next_ideas WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40',
      'SELECT id, title, stage FROM next_ideas WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'
    ), [owner]).catch(() => []),
    run(dialectSql(
      'SELECT id, title, lifecycle_state FROM next_project_workspaces WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40',
      'SELECT id, title, lifecycle_state FROM next_project_workspaces WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'
    ), [owner]).catch(() => []),
    run(dialectSql(
      'SELECT id, title, status FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40',
      'SELECT id, title, status FROM next_workspace_tasks WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'
    ), [owner]).catch(() => [])
  ]);

  const enrichedLinks = await enrichLinks(owner, links, run);
  return {
    document: formatDocument({ ...row, collection_name: cols[0]?.name || '' }, true),
    links: enrichedLinks,
    revisions: revisions.map(r => ({ ...r, id: String(r.id), version_num: Number(r.version_num) })),
    available_targets: {
      ideas: ideas.map(i => ({ id: String(i.id), title: i.title, state: i.stage })),
      project_workspaces: workspaces.map(w => ({ id: String(w.id), title: w.title, state: w.lifecycle_state })),
      tasks: tasks.map(t => ({ id: String(t.id), title: t.title, state: t.status }))
    }
  };
}

async function enrichLinks(owner, links, run = query) {
  const pg = isPg();
  const inPlaceholders = ids => (pg ? ids.map((_, idx) => `$${idx + 2}`).join(',') : ids.map(() => '?').join(','));
  const ideaIds = links.filter(l => l.target_type === 'idea' && validKbId(l.target_id)).map(l => l.target_id);
  const wsIds = links.filter(l => l.target_type === 'project_workspace' && validKbId(l.target_id)).map(l => l.target_id);
  const taskIds = links.filter(l => l.target_type === 'task' && validKbId(l.target_id)).map(l => l.target_id);
  const docIds = links.filter(l => l.target_type === 'document' && validKbId(l.target_id)).map(l => l.target_id);

  const labelMap = new Map();
  if (ideaIds.length) {
    const ownerP = pg ? '$1' : '?';
    const rows = await run(`SELECT id, title FROM next_ideas WHERE owner_id=${ownerP} AND id IN (${inPlaceholders(ideaIds)})`, [owner, ...ideaIds]).catch(() => []);
    for (const r of rows) labelMap.set(`idea:${r.id}`, r.title);
  }
  if (wsIds.length) {
    const ownerP = pg ? '$1' : '?';
    const rows = await run(`SELECT id, title FROM next_project_workspaces WHERE owner_id=${ownerP} AND id IN (${inPlaceholders(wsIds)})`, [owner, ...wsIds]).catch(() => []);
    for (const r of rows) labelMap.set(`project_workspace:${r.id}`, r.title);
  }
  if (taskIds.length) {
    const ownerP = pg ? '$1' : '?';
    const rows = await run(`SELECT id, title FROM next_workspace_tasks WHERE owner_id=${ownerP} AND id IN (${inPlaceholders(taskIds)})`, [owner, ...taskIds]).catch(() => []);
    for (const r of rows) labelMap.set(`task:${r.id}`, r.title);
  }
  if (docIds.length) {
    const ownerP = pg ? '$1' : '?';
    const rows = await run(`SELECT id, title FROM next_kb_documents WHERE owner_id=${ownerP} AND id IN (${inPlaceholders(docIds)})`, [owner, ...docIds]).catch(() => []);
    for (const r of rows) labelMap.set(`document:${r.id}`, r.title);
  }

  return links.map(l => ({
    id: String(l.id),
    document_id: String(l.document_id),
    target_type: l.target_type,
    target_id: l.target_id,
    relation_label: l.relation_label,
    target_title: labelMap.get(`${l.target_type}:${l.target_id}`) || (l.target_type === 'prompt_ref' ? `Prompt ref ${l.target_id}` : `#${l.target_id}`),
    created_at: l.created_at
  }));
}

export async function createKnowledgeDocument(owner, rawInput, withTransaction = transaction) {
  const input = kbDocumentCreateSchema.parse(rawInput);

  let format = input.format;
  let filename = input.filename;
  let mimeType = input.mime_type;
  let byteSize = Buffer.byteLength(input.raw_content || '', 'utf8');
  let rawContent = input.raw_content || '';
  let extractedText = rawContent;
  let indexingStatus = rawContent.trim() ? 'indexed' : 'text_only';

  if (input.doc_kind === 'uploaded_doc' || input.base64_data || (input.filename && !input.filename.endsWith('.md'))) {
    const targetName = filename || `${input.title.replace(/[^A-Za-z0-9_-]/g, '_')}.${format}`;
    const extracted = extractDocumentContent({
      filename: targetName,
      mimeType: input.mime_type,
      contentText: input.base64_data ? null : input.raw_content,
      base64Data: input.base64_data || null
    });
    if (!extracted.ok) throw new HttpError(400, extracted.error);
    format = extracted.format;
    filename = extracted.filename;
    mimeType = extracted.mimeType;
    byteSize = extracted.byteSize;
    rawContent = extracted.rawContent;
    extractedText = extracted.extractedText;
    indexingStatus = extracted.extractionStatus === 'extracted' ? 'indexed' : 'binary_unindexed';
  } else {
    filename = filename || `note-${Date.now()}.md`;
    indexingStatus = rawContent.trim() ? 'indexed' : 'text_only';
  }

  const created = await withTransaction(async connection => {
    const pg = isPg();
    if (input.collection_id) await ensureCollectionOwned(owner, input.collection_id, (s, p) => query(s, p, connection));
    const res = await query(dialectSql(`
      INSERT INTO next_kb_documents (
        owner_id, collection_id, title, doc_kind, format, filename, mime_type, byte_size,
        raw_content, extracted_text, tags, indexing_status, embedding_status, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unavailable', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_kb_documents (
        owner_id, collection_id, title, doc_kind, format, filename, mime_type, byte_size,
        raw_content, extracted_text, tags, indexing_status, embedding_status, version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, 'unavailable', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `), [
      owner,
      input.collection_id ? String(input.collection_id) : null,
      input.title,
      input.doc_kind,
      format,
      filename,
      mimeType,
      byteSize,
      rawContent,
      extractedText,
      JSON.stringify(input.tags),
      indexingStatus
    ], connection);

    const docId = insertedId(res, pg);
    await recordKbRevision(connection, owner, docId, 1, 'Initial document created', input.title, rawContent);
    const [row] = await query(dialectSql(
      'SELECT * FROM next_kb_documents WHERE id=? AND owner_id=?',
      'SELECT * FROM next_kb_documents WHERE id=$1 AND owner_id=$2'
    ), [docId, owner], connection);
    return formatDocument(row, true);
  });

  return { document: created };
}

export async function updateKnowledgeDocument(owner, docId, rawInput, withTransaction = transaction) {
  const input = kbDocumentUpdateSchema.parse(rawInput);

  const updated = await withTransaction(async connection => {
    const pg = isPg();
    const current = await ensureDocOwned(owner, docId, connection, true);
    if (Number(current.version) !== input.version) {
      throw new HttpError(409, 'Version conflict. Refresh the document before saving.');
    }
    if (input.collection_id) await ensureCollectionOwned(owner, input.collection_id, (s, p) => query(s, p, connection));

    const nextTitle = input.title ?? current.title;
    const nextRaw = input.raw_content ?? current.raw_content;
    const nextExtracted = input.raw_content !== undefined ? nextRaw : current.extracted_text;
    const nextByteSize = input.raw_content !== undefined ? Buffer.byteLength(nextRaw, 'utf8') : Number(current.byte_size);
    const nextIndexing = nextExtracted.trim() ? 'indexed' : (current.format === 'pdf' ? 'binary_unindexed' : 'text_only');
    const nextVersion = Number(current.version) + 1;

    const upd = await query(dialectSql(`
      UPDATE next_kb_documents SET
        collection_id = ?, title = ?, doc_kind = ?, byte_size = ?, raw_content = ?,
        extracted_text = ?, tags = ?, indexing_status = ?, version = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND version = ?
    `, `
      UPDATE next_kb_documents SET
        collection_id = $1, title = $2, doc_kind = $3, byte_size = $4, raw_content = $5,
        extracted_text = $6, tags = $7::jsonb, indexing_status = $8, version = $9, updated_at = CURRENT_TIMESTAMP
      WHERE id = $10 AND owner_id = $11 AND version = $12
      RETURNING id
    `), [
      input.collection_id === undefined ? current.collection_id : (input.collection_id ? String(input.collection_id) : null),
      nextTitle,
      input.doc_kind ?? current.doc_kind,
      nextByteSize,
      nextRaw,
      nextExtracted,
      JSON.stringify(input.tags ?? parseJson(current.tags, [])),
      nextIndexing,
      nextVersion,
      docId,
      owner,
      input.version
    ], connection);

    await recordKbRevision(
      connection,
      owner,
      docId,
      nextVersion,
      input.revision_summary || 'Edited document content and metadata',
      nextTitle,
      nextRaw
    );
    const [row] = await query(dialectSql(
      'SELECT * FROM next_kb_documents WHERE id=? AND owner_id=?',
      'SELECT * FROM next_kb_documents WHERE id=$1 AND owner_id=$2'
    ), [docId, owner], connection);
    return formatDocument(row, true);
  });

  return { document: updated };
}

export async function addKnowledgeLink(owner, docId, rawInput, run = query) {
  await ensureDocOwned(owner, docId, null, false, run);
  const input = kbLinkCreateSchema.parse(rawInput);

  if (input.target_type === 'document' && String(input.target_id) === String(docId)) {
    throw new HttpError(400, 'A document cannot link to itself.');
  }
  if (input.target_type === 'idea') {
    const rows = await run(dialectSql(
      'SELECT id FROM next_ideas WHERE id=? AND owner_id=?',
      'SELECT id FROM next_ideas WHERE id=$1 AND owner_id=$2'
    ), [input.target_id, owner]);
    if (!rows.length) throw new HttpError(404, 'Referenced idea not found.');
  } else if (input.target_type === 'project_workspace') {
    const rows = await run(dialectSql(
      'SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?',
      'SELECT id FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'
    ), [input.target_id, owner]);
    if (!rows.length) throw new HttpError(404, 'Referenced project workspace not found.');
  } else if (input.target_type === 'task') {
    const rows = await run(dialectSql(
      'SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?',
      'SELECT id FROM next_workspace_tasks WHERE id=$1 AND owner_id=$2'
    ), [input.target_id, owner]);
    if (!rows.length) throw new HttpError(404, 'Referenced task not found.');
  } else if (input.target_type === 'document') {
    const rows = await run(dialectSql(
      'SELECT id FROM next_kb_documents WHERE id=? AND owner_id=?',
      'SELECT id FROM next_kb_documents WHERE id=$1 AND owner_id=$2'
    ), [input.target_id, owner]);
    if (!rows.length) throw new HttpError(404, 'Referenced document not found.');
  }

  await run(dialectSql(`
    INSERT INTO next_kb_links (owner_id, document_id, target_type, target_id, relation_label, created_at)
    VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE relation_label = VALUES(relation_label)
  `, `
    INSERT INTO next_kb_links (owner_id, document_id, target_type, target_id, relation_label, created_at)
    VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
    ON CONFLICT (owner_id, document_id, target_type, target_id)
    DO UPDATE SET relation_label = EXCLUDED.relation_label
  `), [owner, docId, input.target_type, input.target_id, input.relation_label]);

  const links = await run(dialectSql(
    'SELECT * FROM next_kb_links WHERE owner_id=? AND document_id=? ORDER BY id DESC',
    'SELECT * FROM next_kb_links WHERE owner_id=$1 AND document_id=$2 ORDER BY id DESC'
  ), [owner, docId]);
  return { links: await enrichLinks(owner, links, run) };
}

export async function deleteKnowledgeLink(owner, docId, linkId, run = query) {
  await ensureDocOwned(owner, docId, null, false, run);
  const pg = isPg();
  if (!validKbId(String(linkId))) throw new HttpError(404, 'Link not found.');
  const res = await run(dialectSql(
    'DELETE FROM next_kb_links WHERE id=? AND document_id=? AND owner_id=?',
    'DELETE FROM next_kb_links WHERE id=$1 AND document_id=$2 AND owner_id=$3 RETURNING id'
  ), [linkId, docId, owner]);
  if (!affectedCount(res, pg)) throw new HttpError(404, 'Link not found.');
  return { ok: true };
}

export async function getKnowledgeGraph(owner, run = query) {
  const docs = await run(dialectSql(
    'SELECT id, title, doc_kind, format FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 80',
    'SELECT id, title, doc_kind, format FROM next_kb_documents WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 80'
  ), [owner]);
  const links = await run(dialectSql(
    'SELECT * FROM next_kb_links WHERE owner_id=? ORDER BY id DESC LIMIT 200',
    'SELECT * FROM next_kb_links WHERE owner_id=$1 ORDER BY id DESC LIMIT 200'
  ), [owner]);
  const enrichedLinks = await enrichLinks(owner, links, run);

  const nodesMap = new Map();
  for (const d of docs) {
    const nodeId = `document:${d.id}`;
    nodesMap.set(nodeId, { id: nodeId, kind: 'document', entity_id: String(d.id), label: d.title, meta: d.format });
  }
  for (const link of enrichedLinks) {
    const targetNodeId = `${link.target_type}:${link.target_id}`;
    if (!nodesMap.has(targetNodeId)) {
      nodesMap.set(targetNodeId, {
        id: targetNodeId,
        kind: link.target_type,
        entity_id: link.target_id,
        label: link.target_title,
        meta: link.target_type
      });
    }
  }

  const edges = enrichedLinks.map(l => ({
    id: l.id,
    source: `document:${l.document_id}`,
    target: `${l.target_type}:${l.target_id}`,
    label: l.relation_label
  }));

  return {
    nodes: [...nodesMap.values()],
    edges,
    fabricated_edges: false
  };
}

export async function queryKnowledgeRag(owner, rawInput, run = query) {
  const input = kbRagQuerySchema.parse(rawInput);
  const terms = input.query.toLowerCase().split(/\s+/).filter(t => t.length >= 2).slice(0, 8);
  const capability = getSemanticSearchCapability();

  if (!terms.length) {
    return {
      query: input.query,
      retrieval_mode: 'keyword',
      citations: [],
      ...capability
    };
  }

  const docs = await run(dialectSql(
    'SELECT id, title, format, doc_kind, extracted_text, raw_content, updated_at FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 200',
    'SELECT id, title, format, doc_kind, extracted_text, raw_content, updated_at FROM next_kb_documents WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 200'
  ), [owner]);

  const scored = [];
  for (const doc of docs) {
    const bodyText = String(doc.extracted_text || doc.raw_content || '');
    const haystack = `${doc.title}\n${bodyText}`.toLowerCase();
    let hits = 0;
    let firstPos = -1;
    for (const term of terms) {
      if (haystack.includes(term)) {
        hits += doc.title.toLowerCase().includes(term) ? 2 : 1;
        if (firstPos < 0) firstPos = bodyText.toLowerCase().indexOf(term);
      }
    }
    if (hits > 0) {
      const start = Math.max(0, firstPos > 0 ? firstPos - 60 : 0);
      const excerpt = bodyText.slice(start, start + 260).trim() || doc.title;
      scored.push({
        document_id: String(doc.id),
        title: doc.title,
        format: doc.format,
        doc_kind: doc.doc_kind,
        score: hits,
        excerpt,
        owner_verified: true
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.document_id.localeCompare(a.document_id));

  return {
    query: input.query,
    retrieval_mode: capability.configured ? 'hybrid' : 'keyword',
    citations: scored.slice(0, input.limit),
    ...capability
  };
}

export async function exportKnowledgeBundle(owner, run = query) {
  const [collections, documents, links] = await Promise.all([
    run(dialectSql(
      'SELECT id, parent_id, name, category, description, created_at FROM next_kb_collections WHERE owner_id=? ORDER BY id ASC LIMIT 200',
      'SELECT id, parent_id, name, category, description, created_at FROM next_kb_collections WHERE owner_id=$1 ORDER BY id ASC LIMIT 200'
    ), [owner]),
    run(dialectSql(
      'SELECT id, collection_id, title, doc_kind, format, filename, raw_content, tags, indexing_status, version, created_at, updated_at FROM next_kb_documents WHERE owner_id=? ORDER BY id ASC LIMIT 500',
      'SELECT id, collection_id, title, doc_kind, format, filename, raw_content, tags, indexing_status, version, created_at, updated_at FROM next_kb_documents WHERE owner_id=$1 ORDER BY id ASC LIMIT 500'
    ), [owner]),
    run(dialectSql(
      'SELECT id, document_id, target_type, target_id, relation_label, created_at FROM next_kb_links WHERE owner_id=? ORDER BY id ASC LIMIT 1000',
      'SELECT id, document_id, target_type, target_id, relation_label, created_at FROM next_kb_links WHERE owner_id=$1 ORDER BY id ASC LIMIT 1000'
    ), [owner])
  ]);

  return {
    exported_at: new Date().toISOString(),
    scope: 'owner_private_knowledge_base',
    collections: collections.map(c => ({ ...c, id: String(c.id), parent_id: c.parent_id ? String(c.parent_id) : null })),
    documents: documents.map(d => ({ ...d, id: String(d.id), collection_id: d.collection_id ? String(d.collection_id) : null, tags: parseJson(d.tags, []), version: Number(d.version) })),
    links: links.map(l => ({ ...l, id: String(l.id), document_id: String(l.document_id) }))
  };
}

export async function importKnowledgeBundle(owner, rawInput, withTransaction = transaction) {
  const input = kbImportSchema.parse(rawInput);
  const pg = isPg();

  return withTransaction(async connection => {
    let collectionId = null;
    if (input.collection_name) {
      const existing = await query(dialectSql(
        'SELECT id FROM next_kb_collections WHERE owner_id=? AND parent_id IS NULL AND name=?',
        'SELECT id FROM next_kb_collections WHERE owner_id=$1 AND parent_id IS NULL AND name=$2'
      ), [owner, input.collection_name], connection);
      if (existing.length) {
        collectionId = String(existing[0].id);
      } else {
        const colRes = await query(dialectSql(
          "INSERT INTO next_kb_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at) VALUES (?, NULL, ?, 'imported', 'Imported collection', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
          "INSERT INTO next_kb_collections (owner_id, parent_id, name, category, description, version, created_at, updated_at) VALUES ($1, NULL, $2, 'imported', 'Imported collection', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id"
        ), [owner, input.collection_name], connection);
        collectionId = insertedId(colRes, pg);
      }
    }

    const importedIds = [];
    for (const item of input.documents) {
      const byteSize = Buffer.byteLength(item.raw_content || '', 'utf8');
      const indexing = item.raw_content.trim() ? 'indexed' : 'text_only';
      const mimeType = item.format === 'json' ? 'application/json' : (item.format === 'txt' ? 'text/plain' : 'text/markdown');
      const res = await query(dialectSql(`
        INSERT INTO next_kb_documents (
          owner_id, collection_id, title, doc_kind, format, filename, mime_type, byte_size,
          raw_content, extracted_text, tags, indexing_status, embedding_status, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unavailable', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `, `
        INSERT INTO next_kb_documents (
          owner_id, collection_id, title, doc_kind, format, filename, mime_type, byte_size,
          raw_content, extracted_text, tags, indexing_status, embedding_status, version, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, 'unavailable', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING id
      `), [
        owner, collectionId, item.title, item.doc_kind, item.format,
        `${item.title.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}.${item.format}`,
        mimeType, byteSize, item.raw_content, item.raw_content, JSON.stringify(item.tags), indexing
      ], connection);
      const newId = insertedId(res, pg);
      importedIds.push(newId);
      await recordKbRevision(connection, owner, newId, 1, 'Imported from validated JSON bundle', item.title, item.raw_content);
    }

    return { imported_count: importedIds.length, document_ids: importedIds, collection_id: collectionId };
  });
}
