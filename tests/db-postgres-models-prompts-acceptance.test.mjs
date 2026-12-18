import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import { createIdea } from '../lib/md10-ideas.mjs';
import { createKnowledgeDocument } from '../lib/md11-knowledge.mjs';
import {
  getModelLabOverview,
  listModelsAndRuntimes,
  createRuntime,
  probeRuntime,
  createModelRecord,
  updateModelRecord,
  executePlaygroundRun,
  createBenchmarkRecord,
  createEvaluationRecord
} from '../lib/md12-models.mjs';
import {
  getPromptOverview,
  listPromptCollections,
  createPromptCollection,
  listPrompts,
  getPromptDetail,
  createPrompt,
  updatePrompt,
  restorePromptRevision,
  savePromptEvaluation,
  testPromptTemplate,
  addPromptLink,
  exportPromptBundle,
  importPromptBundle
} from '../lib/md15-prompts.mjs';

const RUN_LIVE = process.env.PG06B_MODELS_PROMPTS === '1';

test('PG-06B.10 AI Model Lab & Prompt Library Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  let ownerId = null;
  let cleanupDone = false;

  try {
    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',
      [`MP Owner ${suffix}`, `mp-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    ownerId = owner.id;

    const { idea } = await createIdea(ownerId, { title: `Model Idea ${suffix}` });
    const { document: kbDoc } = await createKnowledgeDocument(ownerId, {
      title: `Prompt Context ${suffix}`,
      raw_content: 'Quantization notes for Q4_K_M.'
    });

    // 1. Model Lab Runtimes (policy blocks paid external; allowlisted localhost probes cleanly)
    await assert.rejects(
      () => createRuntime(ownerId, {
        name: 'Paid Blocked',
        provider_type: 'external_optional',
        endpoint_url: 'https://api.example.invalid/v1',
        is_paid_external: true
      }),
      err => err?.status === 403
    );

    const { runtime } = await createRuntime(ownerId, {
      name: `Ollama Local ${suffix}`,
      provider_type: 'ollama',
      endpoint_url: 'http://127.0.0.1:11434',
      is_enabled: true,
      allowlisted: true,
      max_concurrency: 2,
      timeout_ms: 5000
    });
    assert.equal(runtime.is_enabled, true);
    assert.equal(runtime.is_paid_external, false);

    // Unavailable runtime fails probe honestly without fabrication
    const probeDown = await probeRuntime(ownerId, runtime.id, {
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); }
    });
    assert.equal(probeDown.runtime.health_status, 'unavailable');

    const probeOk = await probeRuntime(ownerId, runtime.id, {
      fetchImpl: async () => new Response(JSON.stringify({ models: [{ name: 'qwen2.5:7b-q4' }] }), { status: 200 })
    });
    assert.equal(probeOk.runtime.health_status, 'installed');
    assert.deepEqual(probeOk.discovered, ['qwen2.5:7b-q4']);

    // 2. Models + Evidence Guard + Optimistic Locking
    const { model } = await createModelRecord(ownerId, {
      runtime_id: runtime.id,
      name: `qwen2.5-${suffix}`,
      version_tag: '7b',
      architecture: 'qwen2',
      parameter_size: '7B',
      quantization: 'Q4_K_M',
      license: 'Apache-2.0',
      source: 'local',
      availability: 'installed',
      est_vram_mib: 5120,
      est_ram_mib: 4096,
      rtx3080_verified: true,
      idea_id: idea.id,
      kb_document_id: kbDoc.id
    });
    assert.equal(model.rtx3080_verified, false, 'cannot mark RTX 3080 verified without measured VRAM');

    const { model: verifiedModel } = await updateModelRecord(ownerId, model.id, {
      version: 1,
      measured_vram_mib: 5340,
      measured_tps: 48.5,
      rtx3080_verified: true
    });
    assert.equal(verifiedModel.version, 2);
    assert.equal(verifiedModel.rtx3080_verified, true);

    await assert.rejects(
      () => updateModelRecord(ownerId, model.id, { version: 1, notes: 'stale' }),
      err => err?.status === 409
    );

    // 3. Playground Execution (GPU busy guard + mocked local generation)
    const nowIso = new Date().toISOString();
    await assert.rejects(
      () => executePlaygroundRun(
        ownerId,
        { model_id: model.id, prompt_text: 'Summarize PG migration' },
        {
          readSnapshot: async () => ({
            updated_at: nowIso,
            automations: { gaming_v71: { health: { gpu_used_mib: 9000, gpu_total_mib: 10240 } } }
          }),
          fetchImpl: async () => { throw new Error('fetch should not be called when GPU guard triggers'); }
        }
      ),
      err => err?.status === 503
    );

    const playRes = await executePlaygroundRun(
      ownerId,
      { model_id: model.id, prompt_text: 'Summarize PG migration', max_tokens: 128 },
      {
        readSnapshot: async () => ({
          updated_at: nowIso,
          automations: { gaming_v71: { health: { gpu_used_mib: 1024, gpu_total_mib: 10240 } } }
        }),
        fetchImpl: async () => new Response(JSON.stringify({
          response: 'Synthetic local model output.',
          prompt_eval_count: 14,
          eval_count: 9
        }), { status: 200 })
      }
    );
    assert.equal(playRes.run.status, 'completed');
    assert.equal(playRes.run.response_text, 'Synthetic local model output.');

    // 4. Benchmarks & Evaluations
    const { benchmark } = await createBenchmarkRecord(ownerId, {
      model_id: model.id,
      name: `Smoke Bench ${suffix}`,
      dataset_name: 'pg-queries',
      prompt_count: 10,
      avg_latency_ms: 420,
      tokens_per_sec: 46.2,
      output_chars: 1400,
      peak_vram_mib: 5340
    });
    assert.ok(benchmark.id);

    const { evaluation } = await createEvaluationRecord(ownerId, {
      model_id: model.id,
      run_id: playRes.run.id,
      criteria: 'SQL correctness',
      dataset_label: 'pg-suite',
      input_text: 'Convert query',
      expected_answer: 'RETURNING id',
      actual_output: playRes.run.response_text,
      score: 5,
      reviewer_status: 'passed'
    });
    assert.equal(evaluation.version, 1);

    const mlOv = await getModelLabOverview(ownerId, { readSnapshot: async () => null });
    assert.equal(mlOv.metrics.total_models, 1);
    assert.equal(mlOv.metrics.installed, 1);
    assert.equal(mlOv.usage.total_runs, 2);
    assert.equal(mlOv.usage.completed_runs, 1);
    assert.equal(mlOv.usage.blocked_runs, 1);

    const mlList = await listModelsAndRuntimes(
      ownerId,
      new URL(`https://local.test/api/admin/models?search=${suffix}&availability=installed`),
      { readSnapshot: async () => null }
    );
    assert.equal(mlList.models.length, 1);
    assert.equal(mlList.benchmarks.length, 1);
    assert.equal(mlList.evaluations.length, 1);

    // 5. Prompt Library Collections, Templates, Revisions, Restore, Links & Bundles
    const { collection: pCol } = await createPromptCollection(ownerId, {
      name: `Engineering Prompts ${suffix}`,
      category: 'development'
    });
    const pCols = await listPromptCollections(ownerId);
    assert.equal(pCols.data.length, 1);

    const { prompt } = await createPrompt(ownerId, {
      collection_id: pCol.id,
      title: `PG Dialect Helper ${suffix}`,
      content: 'Convert {{dialect}} query cleanly for {{module}}.',
      category: 'development',
      tags: ['postgresql', 'sql'],
      target_model_id: model.id,
      intended_use: 'Backend migration',
      is_favorite: true
    });
    assert.equal(prompt.current_version, 1);
    assert.equal(prompt.is_favorite, true);

    const { prompt: promptUpd } = await updatePrompt(ownerId, prompt.id, {
      version: 1,
      content: 'Convert {{dialect}} query cleanly for {{module}} with returning {{key}}.',
      revision_summary: 'Added key variable'
    });
    assert.equal(promptUpd.current_version, 2);
    assert.equal(promptUpd.version, 2);

    await assert.rejects(
      () => updatePrompt(ownerId, prompt.id, { version: 1, title: 'stale' }),
      err => err?.status === 409
    );

    const pDetail1 = await getPromptDetail(ownerId, prompt.id);
    assert.equal(pDetail1.revisions.length, 2);
    const v1Rev = pDetail1.revisions.find(r => r.version_num === 1);
    assert.ok(v1Rev);

    const { prompt: restored } = await restorePromptRevision(ownerId, prompt.id, {
      revision_id: v1Rev.id,
      version: 2
    });
    assert.equal(restored.current_version, 3);
    assert.equal(restored.content, 'Convert {{dialect}} query cleanly for {{module}}.');

    // Literal preview + executed runtime test
    const preview = await testPromptTemplate(ownerId, prompt.id, {
      variables: { dialect: 'PostgreSQL 16', module: 'Prompt Library' },
      execute_runtime: false
    });
    assert.equal(preview.executed, false);
    assert.equal(preview.rendered_input, 'Convert PostgreSQL 16 query cleanly for Prompt Library.');

    const executed = await testPromptTemplate(ownerId, prompt.id, {
      variables: { dialect: 'PostgreSQL 16', module: 'Prompt Library' },
      execute_runtime: true,
      model_id: model.id
    }, {
      readSnapshot: async () => null,
      fetchImpl: async () => new Response(JSON.stringify({ response: 'Evaluated output.', eval_count: 5 }), { status: 200 })
    });
    assert.equal(executed.executed, true);

    await savePromptEvaluation(ownerId, prompt.id, {
      model_id: model.id,
      rendered_input: 'Manual eval input',
      output_text: 'Manual eval output',
      rating: 5,
      notes: 'Clean'
    });

    const pLinked1 = await addPromptLink(ownerId, prompt.id, {
      target_type: 'idea',
      target_id: idea.id,
      relation_label: 'initial'
    });
    assert.equal(pLinked1.links.length, 1);
    const pLinked2 = await addPromptLink(ownerId, prompt.id, {
      target_type: 'idea',
      target_id: idea.id,
      relation_label: 'final_ref'
    });
    assert.equal(pLinked2.links.length, 1);
    assert.equal(pLinked2.links[0].relation_label, 'final_ref');

    const pList = await listPrompts(
      ownerId,
      new URL(`https://local.test/api/admin/prompts?category=development&collection_id=${pCol.id}&favorite=1&tag=postgresql&search=${suffix}`)
    );
    assert.equal(pList.count, 1);

    const pOv = await getPromptOverview(ownerId);
    assert.equal(pOv.metrics.total, 1);
    assert.equal(pOv.metrics.favorites, 1);
    assert.equal(pOv.metrics.development, 1);

    const pExp = await exportPromptBundle(ownerId);
    assert.equal(pExp.prompts.length, 1);
    const pImp = await importPromptBundle(ownerId, {
      collection_name: `Imported Prompts ${suffix}`,
      prompts: [{ title: `Imported Prompt ${suffix}`, content: 'Hello {{name}}', category: 'writing', tags: ['imported'] }]
    });
    assert.equal(pImp.imported_count, 1);
  } finally {
    try {
      if (ownerId) {
        await query('DELETE FROM next_prompt_links WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_prompt_evaluations WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_prompt_revisions WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_prompts WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_prompt_collections WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ai_evaluations WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ai_benchmarks WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ai_runs WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ai_models WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ai_runtimes WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_kb_revisions WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_kb_documents WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_idea_revisions WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_ideas WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM users WHERE id = $1', [ownerId]);
        const [r1] = await query('SELECT COUNT(*)::int AS cnt FROM next_ai_models WHERE owner_id = $1', [ownerId]);
        const [r2] = await query('SELECT COUNT(*)::int AS cnt FROM next_prompts WHERE owner_id = $1', [ownerId]);
        const [r3] = await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [ownerId]);
        cleanupDone = Number(r1.cnt) === 0 && Number(r2.cnt) === 0 && Number(r3.cnt) === 0;
      }
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.10 rows cleaned up');
});
