import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addKnowledgeLink,
  createEmbeddingProviderInterface,
  createVectorStoreAdapter,
  getKnowledgeGraph,
  getSemanticSearchCapability,
  kbImportSchema,
  queryKnowledgeRag
} from '../lib/md11-knowledge.mjs';
import { parseSafeMarkdownBlocks, tokenizeSafeInlineMarkdown } from '../lib/knowledge-text.mjs';

test('MD-11 Markdown parser sanitizes dangerous URLs and keeps safe blocks', () => {
  const blocks = parseSafeMarkdownBlocks('# Title\n\n> Note\n\n- item one\n\n```js\nconst x = 1;\n```');
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'quote');
  assert.equal(blocks[2].type, 'list');
  assert.equal(blocks[3].type, 'code');

  const inline = tokenizeSafeInlineMarkdown('Visit [evil](javascript:alert(1)) or [ok](https://shivpatel.in)');
  assert.equal(inline.some(t => t.type === 'link' && String(t.href).startsWith('javascript:')), false);
  assert.equal(inline.some(t => t.type === 'link' && t.href === 'https://shivpatel.in/'), true);
});

test('MD-11 semantic search and vector adapters remain explicitly unavailable by default', async () => {
  const cap = getSemanticSearchCapability({});
  assert.equal(cap.configured, false);
  assert.equal(cap.status, 'unavailable');
  assert.equal(cap.ai_runtime_configured, false);
  assert.equal(cap.postgres_shared_mutated, false);

  const embedder = createEmbeddingProviderInterface({});
  assert.equal(embedder.isAvailable(), false);
  await assert.rejects(() => embedder.embedTexts(['hello']), err => err.status === 503);

  const adapter = createVectorStoreAdapter({});
  assert.equal(adapter.isAvailable(), false);
  assert.equal(adapter.touchesSharedProductionPostgres, false);
});

test('MD-11 rejects self-linking documents and enforces import bounds', async () => {
  const fakeRun = async sql => {
    if (sql.includes('SELECT * FROM next_kb_documents')) return [{ id: 5, owner_id: 1, title: 'Doc 5' }];
    return [];
  };
  await assert.rejects(
    () => addKnowledgeLink(1, '5', { target_type: 'document', target_id: '5', relation_label: 'dup' }, fakeRun),
    err => err.status === 400
  );

  assert.equal(kbImportSchema.safeParse({ documents: [] }).success, false);
  assert.equal(kbImportSchema.safeParse({
    documents: Array.from({ length: 51 }, (_, i) => ({ title: `D${i}` }))
  }).success, false);
});

test('MD-11 RAG retrieval and knowledge graph operate strictly on stored records', async () => {
  const run = async sql => {
    if (sql.includes('FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 200')) {
      return [
        { id: 1, title: 'CUDA Memory Guide', format: 'md', doc_kind: 'markdown_note', extracted_text: 'Use unified quantization to reduce VRAM on RTX 3080.', raw_content: '', updated_at: '2026-12-09' },
        { id: 2, title: 'Unrelated Note', format: 'txt', doc_kind: 'uploaded_doc', extracted_text: 'Cooking recipe', raw_content: '', updated_at: '2026-12-09' }
      ];
    }
    if (sql.includes('FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 80')) {
      return [{ id: 1, title: 'CUDA Memory Guide', doc_kind: 'markdown_note', format: 'md' }];
    }
    if (sql.includes('FROM next_kb_links WHERE owner_id=? ORDER BY id DESC LIMIT 200')) {
      return [{ id: 9, document_id: 1, target_type: 'idea', target_id: '42', relation_label: 'supports', created_at: '2026-12-09' }];
    }
    if (sql.includes('FROM next_ideas')) {
      return [{ id: 42, title: 'Private AI Compiler' }];
    }
    return [];
  };

  const rag = await queryKnowledgeRag(1, { query: 'VRAM quantization', limit: 5 }, run);
  assert.equal(rag.retrieval_mode, 'keyword');
  assert.equal(rag.ai_runtime_configured, false);
  assert.equal(rag.citations.length, 1);
  assert.equal(rag.citations[0].document_id, '1');

  const graph = await getKnowledgeGraph(1, run);
  assert.equal(graph.fabricated_edges, false);
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].source, 'document:1');
  assert.equal(graph.edges[0].target, 'idea:42');
});
