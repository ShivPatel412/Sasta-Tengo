import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  conversationCreateSchema,
  convertIdeaToProjectWorkspace,
  ideaCreateSchema,
  resourceCreateSchema,
  updateIdea
} from '../lib/md10-ideas.mjs';
import { extractDocumentContent, sanitizeFilename } from '../lib/knowledge-text.mjs';

test('MD-10 idea schemas validate inputs and reject unsafe URLs', () => {
  const valid = ideaCreateSchema.parse({
    title: 'Local Vector Lab',
    tags: ['ai', 'local'],
    priority: 'high',
    stage: 'researching'
  });
  assert.equal(valid.stage, 'researching');
  assert.throws(() => resourceCreateSchema.parse({
    kind: 'website',
    title: 'Bad',
    url: 'javascript:alert(1)'
  }));
  assert.throws(() => conversationCreateSchema.parse({
    provider: 'gemini',
    title: 'Missing url',
    import_method: 'share_link',
    content: 'Hello'
  }));
});

test('MD-10 document extraction handles md, json, FlateDecode pdf, and rejects unsafe uploads', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  const badExt = extractDocumentContent({ filename: 'run.sh', contentText: 'rm -rf /' });
  assert.equal(badExt.ok, false);

  const html = extractDocumentContent({ filename: 'page.html', contentText: '<script>alert(1)</script>' });
  assert.equal(html.ok, false);

  const md = extractDocumentContent({ filename: 'spec.md', contentText: '# Spec\nDetails' });
  assert.equal(md.ok, true);
  assert.equal(md.extractionStatus, 'extracted');

  const stream = deflateSync(Buffer.from('BT (Hello Idea PDF) Tj ET', 'latin1'));
  const fakePdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1'),
    stream,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')
  ]);
  const pdfRes = extractDocumentContent({
    filename: 'research.pdf',
    mimeType: 'application/pdf',
    base64Data: fakePdf.toString('base64')
  });
  assert.equal(pdfRes.ok, true);
  assert.equal(pdfRes.extractionStatus, 'extracted');
  assert.match(pdfRes.extractedText, /Hello Idea PDF/);
});

test('MD-10 updateIdea enforces optimistic version checks and preserves omitted fields', async () => {
  const capturedUpdates = [];
  const existingRow = {
    id: 10, owner_id: 1, title: 'Original Idea', stage: 'saved', priority: 'high',
    category: 'AI', collection_name: 'Lab', tags: ['rag', 'cuda'],
    description: 'Keep me', problem_statement: 'Prob', target_audience: 'Devs',
    proposed_solution: 'Sol', business_opportunity: 'Opp',
    research_notes: '{}', business_research: '{}', technical_research: '{}',
    revisit_at: '2026-12-31', version: 2
  };
  const fakeTx = async fn => fn({
    async execute(sql, params) {
      if (sql.includes('UPDATE next_ideas SET')) capturedUpdates.push(params);
      if (sql.includes('SELECT * FROM next_ideas')) return [[existingRow]];
      if (sql.includes('SELECT COALESCE(MAX(revision_num)')) return [[{ max_rev: 1 }]];
      return [{ insertId: 1 }];
    }
  });
  await assert.rejects(
    () => updateIdea(1, '10', { version: 1, title: 'Stale write' }, fakeTx),
    err => err.status === 409
  );
  await updateIdea(1, '10', { version: 2, stage: 'researching' }, fakeTx);
  assert.equal(capturedUpdates.length, 1);
  assert.equal(capturedUpdates[0][0], 'Original Idea');
  assert.equal(capturedUpdates[0][4], JSON.stringify(['rag', 'cuda']));
  assert.equal(capturedUpdates[0][5], 'high');
  assert.equal(capturedUpdates[0][14], '2026-12-31');
});

test('MD-10 convertIdeaToProjectWorkspace prevents duplicate conversion and keeps private_draft', async () => {
  const queries = [];
  const fakeTx = async fn => fn({
    async execute(sql, params) {
      queries.push([sql.replace(/\s+/g, ' ').trim(), params]);
      if (sql.includes('SELECT * FROM next_ideas WHERE id=? AND owner_id=? FOR UPDATE')) {
        return [[{
          id: 42,
          owner_id: 1,
          title: 'Private AI Compiler',
          description: 'Explore local inference compiler',
          category: 'AI',
          priority: 'high',
          stage: 'ready',
          problem_statement: 'High VRAM overhead',
          proposed_solution: 'Quantized graph fusion',
          business_opportunity: 'Developer tooling',
          research_notes: JSON.stringify({ architecture: 'Graph IR' }),
          business_research: JSON.stringify({ business_model: 'Pro tier' }),
          technical_research: JSON.stringify({ stacks: ['Rust', 'CUDA'] }),
          converted_workspace_id: null,
          version: 3
        }]];
      }
      if (sql.includes('SELECT kind, title, url FROM next_idea_resources')) return [[{ kind: 'github', title: 'Repo', url: 'https://github.com/example/repo' }]];
      if (sql.includes('SELECT * FROM next_idea_roadmap_items')) return [[{ item_kind: 'phase', title: 'Phase 1', description: 'IR', acceptance_criteria: '', status: 'planned', due_date: null }]];
      if (sql.includes('SELECT COUNT(*) AS c')) return [[{ c: 1 }]];
      if (sql.includes('INSERT INTO next_project_workspaces')) return [{ insertId: 901 }];
      if (sql.includes('SELECT COALESCE(MAX(revision_num)')) return [[{ max_rev: 2 }]];
      if (sql.includes('SELECT * FROM next_ideas WHERE id=? AND owner_id=?')) return [[{ id: 42, stage: 'converted', converted_workspace_id: 901, version: 4, research_notes: '{}', business_research: '{}', technical_research: '{}', tags: '[]' }]];
      if (sql.includes('SELECT * FROM next_project_workspaces WHERE id=? AND owner_id=?')) return [[{ id: 901, project_id: null, readiness_state: 'private_draft', lifecycle_state: 'planning', version: 1 }]];
      return [{ insertId: 1 }];
    }
  });

  const out = await convertIdeaToProjectWorkspace(1, '42', { version: 3 }, fakeTx);
  assert.equal(out.workspace_id, '901');
  assert.equal(out.workspace.project_id, null);
  assert.equal(out.workspace.readiness_state, 'private_draft');
  assert.ok(!queries.some(([s]) => s.includes('INSERT INTO projects ')));

  const dupTx = async fn => fn({
    async execute() {
      return [[{ id: 42, stage: 'converted', converted_workspace_id: 901, version: 4 }]];
    }
  });
  await assert.rejects(
    () => convertIdeaToProjectWorkspace(1, '42', { version: 4 }, dupTx),
    err => err.status === 409
  );
});
