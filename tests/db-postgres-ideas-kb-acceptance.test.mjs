import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import {
  getIdeaOverview,
  listIdeas,
  getIdeaDetail,
  createIdea,
  updateIdea,
  addIdeaConversation,
  deleteIdeaConversation,
  addIdeaDocument,
  deleteIdeaDocument,
  addIdeaResource,
  deleteIdeaResource,
  addIdeaRoadmapItem,
  updateIdeaRoadmapItem,
  deleteIdeaRoadmapItem,
  addIdeaReminder,
  updateIdeaReminder,
  convertIdeaToProjectWorkspace
} from '../lib/md10-ideas.mjs';
import {
  getKnowledgeOverview,
  listCollections,
  createCollection,
  listKnowledgeDocuments,
  getKnowledgeDocumentDetail,
  createKnowledgeDocument,
  updateKnowledgeDocument,
  addKnowledgeLink,
  deleteKnowledgeLink,
  getKnowledgeGraph,
  queryKnowledgeRag,
  exportKnowledgeBundle,
  importKnowledgeBundle
} from '../lib/md11-knowledge.mjs';

const RUN_LIVE = process.env.PG06B_IDEAS_KB === '1';

test('PG-06B.09 Idea Vault & Knowledge Base Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const todayIso = new Date().toISOString().slice(0, 10);
  let ownerId = null;
  let cleanupDone = false;

  try {
    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',
      [`IKB Owner ${suffix}`, `ikb-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    ownerId = owner.id;

    // 1. Idea Vault CRUD + Revisions + Optimistic Locking
    const { idea } = await createIdea(ownerId, {
      title: `PG Vector Idea ${suffix}`,
      description: 'Private research workspace idea',
      category: 'architecture',
      collection_name: 'pg-suite',
      tags: ['pgvector', 'ai-lab'],
      priority: 'high',
      stage: 'researching',
      problem_statement: 'Cross-module retrieval latency',
      target_audience: 'Internal engineering',
      proposed_solution: 'Deterministic keyword + pgvector hybrid adapter',
      business_opportunity: 'Faster project discovery',
      research_notes: { architecture: 'Two-stage retrieval', feasibility: 'Verified schema' },
      technical_research: { stacks: ['PostgreSQL', 'Node.js'] },
      revisit_at: todayIso
    });
    assert.equal(idea.version, 1);

    const { idea: updIdea } = await updateIdea(ownerId, idea.id, {
      version: 1,
      description: 'Updated description with benchmarks',
      revision_summary: 'Added latency benchmark notes'
    });
    assert.equal(updIdea.version, 2);

    await assert.rejects(
      () => updateIdea(ownerId, idea.id, { version: 1, title: 'stale' }),
      err => err?.status === 409
    );

    // 2. Conversations, Documents, Resources, Roadmap, Reminders
    const { conversation: conv } = await addIdeaConversation(ownerId, idea.id, {
      provider: 'gemini',
      title: `Gemini Session ${suffix}`,
      import_method: 'pasted',
      content: 'Unverified brainstorm transcript.'
    });
    assert.equal(conv.untrusted_notice, 'Imported as untrusted text');
    const { conversation: convDel } = await addIdeaConversation(ownerId, idea.id, {
      provider: 'chatgpt',
      title: 'Temp',
      import_method: 'share_link',
      share_url: 'https://chat.openai.com/share/example',
      content: 'Temporary'
    });
    await deleteIdeaConversation(ownerId, idea.id, convDel.id);

    const { document: iDoc } = await addIdeaDocument(ownerId, idea.id, {
      title: `Spec Doc ${suffix}`,
      filename: 'spec.md',
      mime_type: 'text/markdown',
      content_text: '# Architecture Spec\nPgvector lives in public schema.',
      notes: 'Draft notes'
    });
    assert.equal(iDoc.extraction_status, 'extracted');
    const { document: iDocDel } = await addIdeaDocument(ownerId, idea.id, {
      title: 'Temp Doc',
      filename: 'tmp.txt',
      mime_type: 'text/plain',
      content_text: 'temp'
    });
    await deleteIdeaDocument(ownerId, idea.id, iDocDel.id);

    const { resource: ghRes } = await addIdeaResource(ownerId, idea.id, {
      kind: 'github',
      title: 'Reference Repo',
      url: 'https://github.com/pgvector/pgvector-node',
      collection_name: 'pg-suite'
    });
    const { resource: tmpRes } = await addIdeaResource(ownerId, idea.id, {
      kind: 'website',
      title: 'Temp',
      url: 'https://example.invalid/tmp'
    });
    await deleteIdeaResource(ownerId, idea.id, tmpRes.id);
    assert.ok(ghRes.id);

    const { item: phase } = await addIdeaRoadmapItem(ownerId, idea.id, {
      item_kind: 'phase',
      title: 'Phase 1 Schema',
      description: 'Validate pgvector indexes',
      status: 'completed'
    });
    const { item: ms } = await addIdeaRoadmapItem(ownerId, idea.id, {
      item_kind: 'milestone',
      title: 'Staging Benchmark Gate',
      acceptance_criteria: 'Sub-25ms query p95',
      due_date: todayIso,
      status: 'in_progress'
    });
    const { item: phaseUpd } = await updateIdeaRoadmapItem(ownerId, idea.id, phase.id, {
      version: 1,
      description: 'Validated pgvector 0.8.7'
    });
    assert.equal(phaseUpd.version, 2);
    await assert.rejects(
      () => updateIdeaRoadmapItem(ownerId, idea.id, phase.id, { version: 1, status: 'planned' }),
      err => err?.status === 409
    );
    const { item: tmpItem } = await addIdeaRoadmapItem(ownerId, idea.id, {
      item_kind: 'research_task',
      title: 'Disposable Task'
    });
    await deleteIdeaRoadmapItem(ownerId, idea.id, tmpItem.id);
    assert.ok(ms.id);

    const { reminder: rem } = await addIdeaReminder(ownerId, idea.id, {
      title: 'Review vector indexing',
      remind_at: todayIso,
      status: 'pending'
    });
    const { reminder: remUpd } = await updateIdeaReminder(ownerId, idea.id, rem.id, {
      version: 1,
      notes: 'Scheduled review'
    });
    assert.equal(remUpd.version, 2);

    // 3. Idea Filters + Overview + Tag JSONB Containment + Date Filters
    const ideaList = await listIdeas(
      ownerId,
      new URL(`https://local.test/api/admin/ideas?search=${suffix}&stage=researching&priority=high&category=architecture&collection=pg-suite&tag=pgvector&date_from=${todayIso}&date_to=${todayIso}`)
    );
    assert.equal(ideaList.count, 1);
    assert.equal(ideaList.data[0].conversation_count, 1);
    assert.equal(ideaList.data[0].document_count, 1);
    assert.equal(ideaList.data[0].resource_count, 1);

    const ideaOv = await getIdeaOverview(ownerId);
    assert.equal(ideaOv.metrics.total, 1);
    assert.equal(ideaOv.metrics.researching, 1);
    assert.equal(ideaOv.metrics.due_reminders, 1);

    // 4. Knowledge Base Collections, Docs, Revisions, Links (ON CONFLICT DO UPDATE), RAG, Export/Import
    const { collection: col } = await createCollection(ownerId, {
      name: `Architecture Docs ${suffix}`,
      category: 'engineering',
      description: 'Core system architecture'
    });
    const { collection: childCol } = await createCollection(ownerId, {
      parent_id: col.id,
      name: `PG Notes ${suffix}`
    });
    assert.equal(childCol.parent_id, col.id);

    const cols = await listCollections(ownerId);
    assert.equal(cols.data.length, 2);

    const { document: kbDoc } = await createKnowledgeDocument(ownerId, {
      collection_id: childCol.id,
      title: `PostgreSQL Indexing Guide ${suffix}`,
      doc_kind: 'markdown_note',
      format: 'md',
      raw_content: '# PG Indexing\nUse GIN indexes for JSONB @> lookups cleanly.',
      tags: ['postgresql', 'indexing']
    });
    assert.equal(kbDoc.version, 1);
    assert.equal(kbDoc.indexing_status, 'indexed');

    const { document: kbUpd } = await updateKnowledgeDocument(ownerId, kbDoc.id, {
      version: 1,
      raw_content: '# PG Indexing v2\nUse GIN and pgvector HNSW safely in public schema.',
      revision_summary: 'Added HNSW note'
    });
    assert.equal(kbUpd.version, 2);

    await assert.rejects(
      () => updateKnowledgeDocument(ownerId, kbDoc.id, { version: 1, title: 'stale' }),
      err => err?.status === 409
    );

    await assert.rejects(
      () => addKnowledgeLink(ownerId, kbDoc.id, { target_type: 'document', target_id: kbDoc.id }),
      err => err?.status === 400
    );

    const linked1 = await addKnowledgeLink(ownerId, kbDoc.id, {
      target_type: 'idea',
      target_id: idea.id,
      relation_label: 'initial'
    });
    assert.equal(linked1.links.length, 1);

    // Upsert duplicate link on same (owner_id, document_id, target_type, target_id)
    const linked2 = await addKnowledgeLink(ownerId, kbDoc.id, {
      target_type: 'idea',
      target_id: idea.id,
      relation_label: 'updated_reference'
    });
    assert.equal(linked2.links.length, 1);
    assert.equal(linked2.links[0].relation_label, 'updated_reference');

    const kbList = await listKnowledgeDocuments(
      ownerId,
      new URL(`https://local.test/api/admin/knowledge?collection_id=${childCol.id}&doc_kind=markdown_note&format=md&tag=postgresql&search=${suffix}`)
    );
    assert.equal(kbList.count, 1);

    const detail = await getKnowledgeDocumentDetail(ownerId, kbDoc.id);
    assert.equal(detail.revisions.length, 2);
    assert.equal(detail.links.length, 1);

    const ideaDetail = await getIdeaDetail(ownerId, idea.id);
    assert.equal(ideaDetail.knowledge_links.length, 1);

    const rag = await queryKnowledgeRag(ownerId, { query: 'HNSW pgvector', limit: 5 });
    assert.equal(rag.retrieval_mode, 'keyword');
    assert.equal(rag.citations.length, 1);
    assert.equal(rag.citations[0].document_id, kbDoc.id);

    const graph = await getKnowledgeGraph(ownerId);
    assert.equal(graph.edges.length, 1);
    assert.equal(graph.fabricated_edges, false);

    const bundle = await exportKnowledgeBundle(ownerId);
    assert.equal(bundle.documents.length, 1);
    const imp = await importKnowledgeBundle(ownerId, {
      collection_name: `Imported ${suffix}`,
      documents: [{ title: `Imported Doc ${suffix}`, doc_kind: 'reference_summary', format: 'md', raw_content: 'Imported body', tags: ['imported'] }]
    });
    assert.equal(imp.imported_count, 1);

    const kbOv = await getKnowledgeOverview(ownerId);
    assert.equal(kbOv.metrics.total, 2);
    assert.equal(kbOv.metrics.collections, 3);
    assert.equal(kbOv.metrics.links, 1);

    await deleteKnowledgeLink(ownerId, kbDoc.id, linked2.links[0].id);

    // 5. Intentional Idea -> Project Conversion (private draft, no duplicate)
    const convRes = await convertIdeaToProjectWorkspace(ownerId, idea.id, {
      version: 2,
      lifecycle_state: 'planning',
      internal_notes: 'Converted during PG-06B.09 acceptance.'
    });
    assert.ok(convRes.workspace_id);
    assert.equal(convRes.workspace.readiness_state, 'private_draft');
    assert.equal(convRes.idea.stage, 'converted');
    assert.equal(convRes.idea.version, 3);

    await assert.rejects(
      () => convertIdeaToProjectWorkspace(ownerId, idea.id, { version: 3 }),
      err => err?.status === 409
    );
  } finally {
    try {
      if (ownerId) {
        await query('DELETE FROM next_kb_links WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_kb_revisions WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_kb_documents WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_kb_collections WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_revisions WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_reminders WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_roadmap_items WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_resources WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_documents WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_conversations WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ideas WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_project_events WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_project_milestones WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_project_phases WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_project_workspaces WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM users WHERE id = $1', [ownerId]);
        const [r1] = await query('SELECT COUNT(*)::int AS cnt FROM next_ideas WHERE owner_id = $1', [ownerId]);
        const [r2] = await query('SELECT COUNT(*)::int AS cnt FROM next_kb_documents WHERE owner_id = $1', [ownerId]);
        const [r3] = await query('SELECT COUNT(*)::int AS cnt FROM next_project_workspaces WHERE owner_id = $1', [ownerId]);
        const [r4] = await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [ownerId]);
        cleanupDone = Number(r1.cnt) === 0 && Number(r2.cnt) === 0 && Number(r3.cnt) === 0 && Number(r4.cnt) === 0;
      }
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.09 rows cleaned up');
});
