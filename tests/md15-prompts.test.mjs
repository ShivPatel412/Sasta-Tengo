import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTemplateVariables,
  promptImportSchema,
  renderPromptTemplate,
  restorePromptRevision,
  testPromptTemplate
} from '../lib/md15-prompts.mjs';

test('MD-15 template engine performs safe literal substitution without code execution', () => {
  const content = 'Analyze {{topic}} using {{tone}}. Raw js ${{process.exit(1)}} stays untouched.';
  const vars = extractTemplateVariables(content);
  assert.deepEqual(vars.map(v => v.name), ['topic', 'tone']);

  const rendered = renderPromptTemplate(content, {
    topic: '<script>alert(1)</script>',
    tone: 'concise engineering style'
  });
  assert.match(rendered, /Analyze <script>alert\(1\)<\/script> using concise engineering style/);
  assert.match(rendered, /\$\{\{process\.exit\(1\)\}\}/);
});

test('MD-15 restorePromptRevision enforces version conflict checks and records restored snapshot', async () => {
  const updates = [];
  const tx = async fn => fn({
    async execute(sql, params) {
      if (sql.includes('FROM next_prompts')) {
        return [[{ id: 12, owner_id: 1, title: 'Prompt v2', content: 'v2 body', current_version: 2, version: 2 }]];
      }
      if (sql.includes('FROM next_prompt_revisions')) {
        return [[{ id: 8, prompt_id: 12, owner_id: 1, version_num: 1, title_snapshot: 'Prompt v1', content_snapshot: 'v1 body', variables_snapshot: '[]' }]];
      }
      if (sql.includes('UPDATE next_prompts')) updates.push(params);
      return [{ insertId: 1 }];
    }
  });

  await assert.rejects(
    () => restorePromptRevision(1, '12', { revision_id: 8, version: 1 }, tx),
    err => err.status === 409
  );
  await restorePromptRevision(1, '12', { revision_id: 8, version: 2 }, tx);
  assert.equal(updates.length, 1);
  assert.equal(updates[0][0], 'Prompt v1');
  assert.equal(updates[0][1], 'v1 body');
});

test('MD-15 prompt test preview runs without invoking external models automatically', async () => {
  const res = await testPromptTemplate(
    1,
    '3',
    { variables: { project: 'SHIV OS' }, execute_runtime: false },
    {
      run: async () => [{ id: 3, owner_id: 1, content: 'Audit {{project}} security.', target_model_id: null }]
    }
  );
  assert.equal(res.executed, false);
  assert.equal(res.rendered_input, 'Audit SHIV OS security.');

  assert.equal(promptImportSchema.safeParse({ prompts: [] }).success, false);
});
