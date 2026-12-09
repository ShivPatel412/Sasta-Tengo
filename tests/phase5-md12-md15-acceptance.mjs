import assert from 'node:assert/strict';

const writeBase = process.env.P7_WRITE_URL || 'http://p7-write:3000';
const readBase = process.env.P7_READ_URL || 'http://p7-review:3000';
const sessionCookie = process.env.P7_SESSION_COOKIE;
const origin = process.env.P7_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Session cookie required');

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

// 1. Auth, origin & read-only gates
for (const ep of ['admin/models', 'admin/models/overview', 'admin/prompts', 'admin/prompts/overview', 'admin/prompts/export']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/models', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { name: 'Bad' } });
await req('admin/prompts', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'Bad', content: 'x' } });
await req('admin/models', 503, { mode: 'review', method: 'POST', data: { name: 'ReadOnly' } });
await req('admin/prompts', 503, { mode: 'review', method: 'POST', data: { title: 'ReadOnly', content: 'x' } });

// 2. Seed Idea Vault, KB Doc & MD-04 Project Workspace for Part 6 + Part 7 cross-links
const idea = (await req('admin/ideas', 201, { method: 'POST', data: { title: 'Local LLM Quantization Idea', stage: 'researching' } })).body.idea;
const kbDoc = (await req('admin/knowledge', 201, { method: 'POST', data: { title: 'RTX 3080 VRAM Research Note', doc_kind: 'markdown_note', format: 'md', raw_content: '# Research\nMeasured tests required.' } })).body.document;
const ws = (await req('admin/project-workspace', 201, { method: 'POST', data: { title: 'Model Evaluation Pipeline', lifecycle_state: 'active' } })).body;
assert.ok(idea.id && kbDoc.id && ws.id);

// 3. MD-12 Runtime policy & probing
await req('admin/models/runtimes', 403, {
  method: 'POST',
  data: { name: 'Paid API', provider_type: 'external_optional', endpoint_url: 'https://api.openai.com', is_paid_external: true }
});
await req('admin/models/runtimes', 400, {
  method: 'POST',
  data: { name: 'Metadata SSRF', provider_type: 'openai_local', endpoint_url: 'http://169.254.169.254', allowlisted: true }
});

const deadRt = (await req('admin/models/runtimes', 201, {
  method: 'POST',
  data: { name: 'Offline Llama', provider_type: 'llama_cpp', endpoint_url: 'http://127.0.0.1:59999', is_enabled: false, allowlisted: true }
})).body.runtime;
const deadProbe = (await req(`admin/models/runtimes/${deadRt.id}/probe`, 200, { method: 'POST', data: {} })).body;
assert.equal(deadProbe.runtime.health_status, 'unavailable');

const mockRt = (await req('admin/models/runtimes', 201, {
  method: 'POST',
  data: { name: 'Mock Local Ollama', provider_type: 'ollama', endpoint_url: process.env.P7_MOCK_ORIGIN || 'http://127.0.0.1:11434', is_enabled: true, allowlisted: true }
})).body.runtime;
const liveProbe = (await req(`admin/models/runtimes/${mockRt.id}/probe`, 200, { method: 'POST', data: {} })).body;
assert.equal(liveProbe.runtime.health_status, 'installed');
assert.ok(liveProbe.discovered.includes('qwen2.5-coder:7b'));

// 4. MD-12 Model registry & compatibility honesty rule
const model = (await req('admin/models', 201, {
  method: 'POST',
  data: {
    runtime_id: mockRt.id,
    name: 'qwen2.5-coder:7b',
    version_tag: 'Q4_K_M',
    architecture: 'qwen2',
    parameter_size: '7B',
    quantization: 'Q4_K_M',
    availability: 'installed',
    est_vram_mib: 5600,
    est_ram_mib: 8192,
    rtx3080_verified: true,
    idea_id: idea.id,
    kb_document_id: kbDoc.id
  }
})).body.model;
// Without measured_vram_mib, rtx3080_verified must remain false!
assert.equal(model.rtx3080_verified, false);
assert.equal(model.compatibility.evidence_status, 'estimate_only_unverified');

// Update with measured telemetry -> now verified_measured
await req(`admin/models/${model.id}`, 409, { method: 'PUT', data: { version: 99, notes: 'Stale' } });
const verifiedModel = (await req(`admin/models/${model.id}`, 200, {
  method: 'PUT',
  data: { version: 1, measured_vram_mib: 5450, measured_tps: 46.2, rtx3080_verified: true }
})).body.model;
assert.equal(verifiedModel.rtx3080_verified, true);
assert.equal(verifiedModel.compatibility.evidence_status, 'verified_measured');

// Playground generation against mock allowlisted Ollama
const pgRun = (await req('admin/models/playground', 200, {
  method: 'POST',
  data: { model_id: model.id, prompt_text: 'Summarize RTX 3080 safety guard.', max_tokens: 128 }
})).body.run;
assert.equal(pgRun.status, 'completed');
assert.match(pgRun.response_text, /Mock Ollama response/i);

// Benchmarks & Evaluations
await req('admin/models/benchmarks', 201, {
  method: 'POST',
  data: { model_id: model.id, name: 'Q4 Latency Suite', avg_latency_ms: 210, tokens_per_sec: 46.2, output_chars: 256, peak_vram_mib: 5450 }
});
await req('admin/models/evaluations', 201, {
  method: 'POST',
  data: { model_id: model.id, run_id: pgRun.id, criteria: 'Accuracy on local architecture', input_text: 'Explain guard', expected_answer: 'VRAM threshold', actual_output: pgRun.response_text, score: 5, reviewer_status: 'passed' }
});

// 5. MD-15 Prompt Library CRUD, safe template substitution, revisions, restore, links & import/export
const pCol = (await req('admin/prompts/collections', 201, {
  method: 'POST',
  data: { name: 'Local Engineering Prompts', category: 'development' }
})).body.collection;

const prompt = (await req('admin/prompts', 201, {
  method: 'POST',
  data: {
    collection_id: pCol.id,
    title: 'Architecture Audit <script>alert(1)</script>',
    description: 'Security & architecture review prompt',
    content: 'Review {{component}} for {{risk_focus}} without running scripts.',
    category: 'development',
    tags: ['security', 'review'],
    target_model_id: model.id,
    intended_use: 'Local code audits',
    is_favorite: true
  }
})).body.prompt;
assert.equal(prompt.current_version, 1);
assert.equal(prompt.variables.length, 2);

const updatedPrompt = (await req(`admin/prompts/${prompt.id}`, 200, {
  method: 'PUT',
  data: {
    version: 1,
    content: 'Review {{component}} carefully across {{risk_focus}} and {{db_engine}}.',
    revision_summary: 'Added db_engine variable'
  }
})).body.prompt;
assert.equal(updatedPrompt.current_version, 2);
assert.equal(updatedPrompt.variables.length, 3);

// Inspect detail and restore v1 revision cleanly
const detail1 = (await req(`admin/prompts/${prompt.id}`, 200)).body;
const v1Rev = detail1.revisions.find(r => r.version_num === 1);
assert.ok(v1Rev);
const restored = (await req(`admin/prompts/${prompt.id}/restore`, 200, {
  method: 'POST',
  data: { revision_id: v1Rev.id, version: updatedPrompt.version }
})).body.prompt;
assert.equal(restored.current_version, 3);
assert.equal(restored.variables.length, 2);

// Safe literal template test (preview only AND mock local runtime execution)
const dryTest = (await req(`admin/prompts/${prompt.id}/test`, 200, {
  method: 'POST',
  data: { variables: { component: 'MD-15 Engine', risk_focus: 'XSS' }, execute_runtime: false }
})).body;
assert.equal(dryTest.executed, false);
assert.equal(dryTest.rendered_input, 'Review MD-15 Engine for XSS without running scripts.');

const liveTest = (await req(`admin/prompts/${prompt.id}/test`, 200, {
  method: 'POST',
  data: { model_id: model.id, variables: { component: 'MD-15 Engine', risk_focus: 'SQLi' }, execute_runtime: true }
})).body;
assert.equal(liveTest.executed, true);
assert.match(liveTest.run.response_text, /Mock Ollama response/);

// Prompt relationships across MD-04 workspace, MD-10 idea, MD-11 kb_doc & automation_workflow
await req(`admin/prompts/${prompt.id}/links`, 201, { method: 'POST', data: { target_type: 'project_workspace', target_id: ws.id, relation_label: 'reviews' } });
await req(`admin/prompts/${prompt.id}/links`, 201, { method: 'POST', data: { target_type: 'idea', target_id: idea.id, relation_label: 'explores' } });
await req(`admin/prompts/${prompt.id}/links`, 201, { method: 'POST', data: { target_type: 'kb_document', target_id: kbDoc.id, relation_label: 'cites' } });
await req(`admin/prompts/${prompt.id}/links`, 201, { method: 'POST', data: { target_type: 'automation_workflow', target_id: 'wf-audit-01', relation_label: 'templates' } });

// Prompt Export & Import
const exported = (await req('admin/prompts/export', 200)).body;
assert.ok(exported.prompts.length >= 1);
const imported = (await req('admin/prompts/import', 201, {
  method: 'POST',
  data: {
    collection_name: 'Imported Prompts',
    prompts: [{ title: 'Imported Checklist Prompt', content: 'Check {{module_name}} checklist.', category: 'research', tags: ['checklist'] }]
  }
})).body;
assert.equal(imported.imported_count, 1);

const modelOv = (await req('admin/models/overview', 200)).body;
assert.equal(modelOv.usage.completed_runs, 2);
assert.ok(modelOv.usage.total_tokens >= 20);
const promptOv = (await req('admin/prompts/overview', 200)).body;
assert.equal(promptOv.metrics.total, 2);
assert.equal(promptOv.metrics.favorites, 1);

console.log(JSON.stringify({
  status: 'PASS',
  checks,
  modelId: model.id,
  promptId: prompt.id,
  completedRuns: modelOv.usage.completed_runs,
  totalPrompts: promptOv.metrics.total
}));
