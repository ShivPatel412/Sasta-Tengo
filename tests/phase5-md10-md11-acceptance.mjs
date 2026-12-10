import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import mysql from 'mysql2/promise';

const writeBase = process.env.P6_WRITE_URL || 'http://p6-write:3000';
const readBase = process.env.P6_READ_URL || 'http://p6-review:3000';
const sessionCookie = process.env.P6_SESSION_COOKIE;
const origin = process.env.P6_ORIGIN || 'https://localhost:3443';
const dbHost = process.env.P6_DB_HOST || 'p6-mysql';
const dbName = process.env.P6_DB_NAME || 'p6_test';
const dbPassword = process.env.P6_DB_PASSWORD;

assert.ok(sessionCookie, 'Session cookie required');
assert.ok(dbPassword && !dbHost.includes('master'), 'Isolated DB required');

let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const res = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      origin: reqOrigin,
      ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  const text = await res.text();
  assert.equal(res.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`);
  checks++;
  return {
    status: res.status,
    headers: res.headers,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth, origin, read-only gates for MD-10 and MD-11
for (const ep of ['admin/ideas', 'admin/ideas/overview', 'admin/knowledge', 'admin/knowledge/overview', 'admin/knowledge/graph', 'admin/knowledge/export']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/ideas', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'Evil' } });
await req('admin/knowledge', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'Evil' } });
await req('admin/ideas', 503, { mode: 'review', method: 'POST', data: { title: 'Readonly' } });
await req('admin/knowledge', 503, { mode: 'review', method: 'POST', data: { title: 'Readonly' } });

// 2. Seed an MD-03 task for cross-module linking
const pool = mysql.createPool({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: dbName, dateStrings: true });
const [taskRes] = await pool.execute(
  "INSERT INTO next_workspace_tasks (owner_id, title, description, status, priority, estimated_minutes, created_at, updated_at) VALUES (1, 'Benchmark Local RAG Embeddings', 'Evaluate CPU throughput', 'in_progress', 'high', 90, UTC_TIMESTAMP(), UTC_TIMESTAMP())"
);
const taskId = String(taskRes.insertId);
checks++;

// 3. MD-10 Idea Vault CRUD, Research Workspace, Business/Tech Research, Version Conflict
const createdIdea = (await req('admin/ideas', 201, {
  method: 'POST',
  data: {
    title: 'Local Hybrid AI Vault <script>alert(1)</script>',
    description: 'Private research workspace and compiler',
    category: 'AI Systems',
    collection_name: 'Core Innovation',
    tags: ['local-ai', 'rag', 'cuda'],
    priority: 'high',
    stage: 'researching',
    problem_statement: 'Cloud tools leak private research notes.',
    target_audience: 'Independent engineers',
    proposed_solution: 'Local MySQL + sanitized knowledge graph.',
    business_opportunity: 'Self-hosted workstation software.',
    revisit_at: '2026-12-31'
  }
})).body.idea;
assert.equal(createdIdea.stage, 'researching');
assert.equal(createdIdea.version, 1);

// Stale version rejected (409)
await req(`admin/ideas/${createdIdea.id}`, 409, {
  method: 'PUT',
  data: { version: 99, title: 'Stale write' }
});

const updatedIdea = (await req(`admin/ideas/${createdIdea.id}`, 200, {
  method: 'PUT',
  data: {
    version: 1,
    stage: 'ready',
    research_notes: {
      technical_notes: 'Zero external paid API calls needed.',
      architecture: 'Next.js + MySQL 8.4 + Safe Markdown AST',
      findings: 'Strict XSS sanitization blocks inline scripts.',
      unresolved_questions: 'Isolated pgvector sidecar timing',
      feasibility: 'High on 64 GB workstation'
    },
    business_research: {
      target_market: 'Solo founders',
      competitors: 'Notion, Obsidian',
      estimated_costs: '$25/mo local hardware power estimate',
      monetization_ideas: 'One-time Pro license',
      business_model: 'Self-hosted workstation edition',
      cost_assumptions: 'Unverified rough electricity estimate',
      verified_facts: 'Zero cloud API token fees'
    },
    technical_research: {
      stacks: ['Next.js', 'MySQL 8.4', 'Node.js'],
      models: ['Local-Keyword-Only'],
      infrastructure: 'WSL2 Ubuntu Docker',
      hardware: 'RTX 3080 10 GB + 64 GB DDR4',
      dependencies: 'mysql2, zod'
    }
  }
})).body.idea;
assert.equal(updatedIdea.stage, 'ready');
assert.equal(updatedIdea.version, 2);
assert.match(updatedIdea.business_research.estimate_disclaimer, /unverified/i);

// 4. MD-10 AI Conversations, Documents (PDF extraction + validation), Resources, Roadmap & Reminders
await req(`admin/ideas/${createdIdea.id}/conversations`, 422, {
  method: 'POST',
  data: { provider: 'chatgpt', title: 'Bad JS URL', import_method: 'share_link', share_url: 'javascript:alert(1)', content: 'hi' }
});

await req(`admin/ideas/${createdIdea.id}/conversations`, 201, {
  method: 'POST',
  data: {
    provider: 'gemini',
    title: 'Architecture Review Thread',
    import_method: 'pasted',
    content: 'User: Design safe vault\nAssistant: Store imported text strictly as untrusted <script>alert(2)</script>.'
  }
});

const pdfStream = deflateSync(Buffer.from('BT (Extracted Architecture Specification PDF) Tj ET', 'latin1'));
const pdfBuf = Buffer.concat([
  Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1'),
  pdfStream,
  Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')
]);
const ideaDoc = (await req(`admin/ideas/${createdIdea.id}/documents`, 201, {
  method: 'POST',
  data: {
    title: 'Architecture PDF Spec',
    filename: 'architecture-spec.pdf',
    mime_type: 'application/pdf',
    base64_data: pdfBuf.toString('base64')
  }
})).body.document;
assert.equal(ideaDoc.extraction_status, 'extracted');
assert.match(ideaDoc.extracted_text, /Extracted Architecture Specification PDF/);

await req(`admin/ideas/${createdIdea.id}/documents`, 400, {
  method: 'POST',
  data: { title: 'Blocked Script', filename: 'exploit.sh', content_text: '#!/bin/sh' }
});

await req(`admin/ideas/${createdIdea.id}/resources`, 201, {
  method: 'POST',
  data: { kind: 'github', title: 'Local Vault Repo', url: 'https://github.com/shivpatel/local-vault', collection_name: 'Repos' }
});
await req(`admin/ideas/${createdIdea.id}/resources`, 422, {
  method: 'POST',
  data: { kind: 'website', title: 'Bad link', url: 'javascript:alert(3)' }
});

await req(`admin/ideas/${createdIdea.id}/roadmap`, 201, {
  method: 'POST',
  data: { item_kind: 'phase', title: 'Phase 1: Core Schema & API', status: 'completed' }
});
await req(`admin/ideas/${createdIdea.id}/roadmap`, 201, {
  method: 'POST',
  data: { item_kind: 'milestone', title: 'M1: Sanitized Markdown Ready', acceptance_criteria: 'Zero XSS in UI', status: 'planned', linked_task_id: taskId }
});
await req(`admin/ideas/${createdIdea.id}/reminders`, 201, {
  method: 'POST',
  data: { title: 'Revisit pgvector sidecar feasibility', remind_at: '2026-12-01' }
});

// 5. Intentional Idea-to-Project Conversion + Duplicate Conversion Protection + Public Site Isolation
const converted = (await req(`admin/ideas/${createdIdea.id}/convert`, 201, {
  method: 'POST',
  data: { version: updatedIdea.version }
})).body;
assert.ok(converted.workspace_id);
assert.equal(converted.workspace.project_id, null);
assert.equal(converted.workspace.readiness_state, 'private_draft');
assert.equal(converted.idea.stage, 'converted');

// Duplicate conversion blocked atomically (409)
await req(`admin/ideas/${createdIdea.id}/convert`, 409, {
  method: 'POST',
  data: { version: converted.idea.version }
});

// Confirm public `projects` table remains empty (never auto-published!)
const [pubProjects] = await pool.execute('SELECT COUNT(*) AS c FROM projects');
assert.equal(Number(pubProjects[0].c), 0, 'Public projects must remain untouched');
checks++;

// Verify MD-04 workspace detail has migrated phase, milestone & event
const md04Detail = (await req(`admin/project-workspace/${converted.workspace_id}`, 200)).body;
assert.ok(md04Detail.phases.length >= 1, 'Phase migrated to MD-04 workspace');
assert.ok(md04Detail.milestones.length >= 1, 'Milestone migrated to MD-04 workspace');
assert.ok(md04Detail.events.some(e => e.event_type === 'converted_from_idea'), 'Conversion provenance recorded');

// Idea search, filter & overview metrics
const ideaOv = (await req('admin/ideas/overview', 200)).body;
assert.equal(ideaOv.metrics.converted, 1);
assert.equal(ideaOv.metrics.due_reminders, 1);
const ideaSearch = (await req('admin/ideas?stage=converted&tag=rag&search=Hybrid', 200)).body;
assert.equal(ideaSearch.count, 1);

// 6. MD-11 Knowledge Base Collections, Markdown Notes, Upload Extraction, Relationships, Graph, RAG, Export/Import
const kbCol = (await req('admin/knowledge/collections', 201, {
  method: 'POST',
  data: { name: 'Engineering Architecture', category: 'Engineering', description: 'System blueprints' }
})).body.collection;
assert.ok(kbCol.id);

const kbDoc = (await req('admin/knowledge', 201, {
  method: 'POST',
  data: {
    collection_id: kbCol.id,
    title: 'Phase 6 Safe Markdown Blueprint',
    doc_kind: 'markdown_note',
    format: 'md',
    raw_content: '# Blueprint\n\n> Keyword RAG citation works with MySQL 8.4.\n\n[Blocked](javascript:alert(9)) and [Safe](https://shivpatel.in)',
    tags: ['architecture', 'security']
  }
})).body.document;
assert.equal(kbDoc.indexing_status, 'indexed');
assert.equal(kbDoc.embedding_status, 'unavailable');

// Stale edit rejected (409), valid edit creates revision
await req(`admin/knowledge/${kbDoc.id}`, 409, { method: 'PUT', data: { version: 99, title: 'Bad' } });
const kbUpdated = (await req(`admin/knowledge/${kbDoc.id}`, 200, {
  method: 'PUT',
  data: {
    version: 1,
    raw_content: '# Blueprint v2\n\n> Keyword RAG citation works with MySQL 8.4 and RTX 3080 workloads.\n\n[Blocked](javascript:alert(9)) and [Safe](https://shivpatel.in)',
    revision_summary: 'Added RTX 3080 note'
  }
})).body.document;
assert.equal(kbUpdated.version, 2);

// Upload PDF document to KB
const kbPdf = (await req('admin/knowledge', 201, {
  method: 'POST',
  data: {
    collection_id: kbCol.id,
    title: 'Uploaded PDF Reference',
    doc_kind: 'uploaded_doc',
    filename: 'kb-ref.pdf',
    mime_type: 'application/pdf',
    base64_data: pdfBuf.toString('base64'),
    tags: ['pdf']
  }
})).body.document;
assert.equal(kbPdf.indexing_status, 'indexed');

// Knowledge links across Idea Vault, MD-04 Project Workspace, MD-03 Task, Prompt ref
await req(`admin/knowledge/${kbDoc.id}/links`, 400, { method: 'POST', data: { target_type: 'document', target_id: kbDoc.id, relation_label: 'self' } });
await req(`admin/knowledge/${kbDoc.id}/links`, 201, { method: 'POST', data: { target_type: 'idea', target_id: createdIdea.id, relation_label: 'resourced_for' } });
await req(`admin/knowledge/${kbDoc.id}/links`, 201, { method: 'POST', data: { target_type: 'project_workspace', target_id: converted.workspace_id, relation_label: 'implements' } });
await req(`admin/knowledge/${kbDoc.id}/links`, 201, { method: 'POST', data: { target_type: 'task', target_id: taskId, relation_label: 'informs' } });
await req(`admin/knowledge/${kbDoc.id}/links`, 201, { method: 'POST', data: { target_type: 'prompt_ref', target_id: 'prompt-arch-01', relation_label: 'uses_prompt' } });

// Verify Knowledge Graph edges
const graph = (await req('admin/knowledge/graph', 200)).body;
assert.equal(graph.fabricated_edges, false);
assert.ok(graph.edges.length >= 4);

// Verify RAG foundation citations & unavailable AI status
const rag = (await req('admin/knowledge/rag', 200, {
  method: 'POST',
  data: { query: 'RTX 3080 blueprint', limit: 5 }
})).body;
assert.equal(rag.ai_runtime_configured, false);
assert.equal(rag.postgres_shared_mutated, false);
assert.equal(rag.retrieval_mode, 'keyword');
assert.ok(rag.citations.some(c => c.document_id === kbDoc.id));

// Verify Knowledge Export + Import
const exported = (await req('admin/knowledge/export', 200)).body;
assert.ok(exported.documents.length >= 2);
const imported = (await req('admin/knowledge/import', 201, {
  method: 'POST',
  data: {
    collection_name: 'Imported Specs',
    documents: [{ title: 'Imported Summary Note', doc_kind: 'reference_summary', format: 'md', raw_content: '# Imported\nVerified bundle import.', tags: ['imported'] }]
  }
})).body;
assert.equal(imported.imported_count, 1);

// Verify Detail includes revisions and real Idea link back to KB
const ideaAfterLink = (await req(`admin/ideas/${createdIdea.id}`, 200)).body;
assert.ok(ideaAfterLink.knowledge_links.some(l => l.document_id === kbDoc.id));

const kbOv = (await req('admin/knowledge/overview', 200)).body;
assert.ok(kbOv.metrics.total >= 3);
assert.ok(kbOv.metrics.links >= 4);

// 7. Pagination sanity check (20 KB documents, page 2 bounded)
for (let i = 1; i <= 18; i++) {
  await req('admin/knowledge', 201, { method: 'POST', data: { title: `Paginated Doc ${i}`, doc_kind: 'markdown_note', format: 'md', raw_content: `Body ${i}` } });
}
const page2 = (await req('admin/knowledge?page=2&limit=15', 200)).body;
assert.ok(page2.count >= 21);
assert.ok(page2.data.length >= 6);

await pool.end();
console.log(JSON.stringify({
  status: 'PASS',
  checks,
  ideaId: createdIdea.id,
  convertedWorkspaceId: converted.workspace_id,
  kbDocId: kbDoc.id,
  totalKbDocs: page2.count,
  publicProjectsUntouched: true
}));
