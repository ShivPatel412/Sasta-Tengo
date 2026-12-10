import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRuntime,
  createRuntimeAdapter,
  evaluateCompatibility,
  executePlaygroundRun,
  inspectVerifiedHardware,
  isAllowedRuntimeUrl
} from '../lib/md12-models.mjs';

test('MD-12 runtime endpoint allowlist blocks metadata SSRF and paid external runtimes', async () => {
  assert.equal(isAllowedRuntimeUrl('http://127.0.0.1:11434'), true);
  assert.equal(isAllowedRuntimeUrl('http://localhost:8080'), true);
  assert.equal(isAllowedRuntimeUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isAllowedRuntimeUrl('https://api.openai.com/v1'), false);

  await assert.rejects(
    () => createRuntime(1, { name: 'Paid Cloud', provider_type: 'external_optional', is_paid_external: true }, { run: async () => [] }),
    err => err.status === 403
  );
});

test('MD-12 compatibility distinguishes unverified estimates from measured RTX 3080 runs', () => {
  const unverified = evaluateCompatibility({ est_vram_mib: 6200, rtx3080_verified: false, measured_vram_mib: null }, { gpu: { total_mib: 10240 } });
  assert.equal(unverified.evidence_status, 'estimate_only_unverified');
  assert.equal(unverified.rtx3080_verified, false);
  assert.match(unverified.warning, /unverified/i);

  const verified = evaluateCompatibility({ est_vram_mib: 6200, measured_vram_mib: 5900, measured_tps: 44.5, rtx3080_verified: true }, { gpu: { total_mib: 10240 } });
  assert.equal(verified.evidence_status, 'verified_measured');
  assert.equal(verified.rtx3080_verified, true);
});

test('MD-12 hardware inspection reports unavailable GPU when collector snapshot is stale', async () => {
  const hw = await inspectVerifiedHardware({ readSnapshot: async () => ({ updated_at: '2020-01-01T00:00:00Z', automations: { gaming_v71: { health: { gpu_used_mib: 9000, gpu_total_mib: 10240 } } } }) });
  assert.equal(hw.gpu.fresh, false);
  assert.equal(hw.gpu.available, false);
  assert.equal(hw.gpu.busy_guard_triggered, false);
});

test('MD-12 playground enforces GPU busy guard and provider adapters format payloads cleanly', async () => {
  const llamaAdapter = createRuntimeAdapter('llama_cpp');
  assert.equal(llamaAdapter.extractText({ content: 'ok' }), 'ok');
  assert.equal(createRuntimeAdapter('ollama').extractText({ response: 'hello' }), 'hello');

  const blockedQueries = [];
  await assert.rejects(
    () => executePlaygroundRun(
      1,
      { model_id: '5', prompt_text: 'Test prompt' },
      {
        run: async sql => {
          blockedQueries.push(sql);
          if (sql.includes('FROM next_ai_models')) return [{ id: 5, runtime_id: 2, name: 'qwen-local' }];
          if (sql.includes('FROM next_ai_runtimes')) return [{ id: 2, provider_type: 'ollama', endpoint_url: 'http://127.0.0.1:11434', is_enabled: 1, allowlisted: 1, is_paid_external: 0, max_concurrency: 1, timeout_ms: 5000 }];
          return [{ insertId: 1 }];
        },
        readSnapshot: async () => ({
          updated_at: new Date().toISOString(),
          automations: { gaming_v71: { health: { gpu_used_mib: 9200, gpu_total_mib: 10240 } } }
        })
      }
    ),
    err => err.status === 503
  );
  assert.ok(blockedQueries.some(s => s.includes("'blocked'")));
});

test('private runtime endpoints require an exact configured literal-IP origin',()=>{
 const env={AI_RUNTIME_ALLOWLIST:'http://192.168.1.10:11434,http://runtime.example.invalid:11434,http://169.254.169.254'};
 assert.equal(isAllowedRuntimeUrl('http://192.168.1.10:11434',env),true);
 assert.equal(isAllowedRuntimeUrl('http://192.168.1.10:11435',env),false);
 assert.equal(isAllowedRuntimeUrl('http://runtime.example.invalid:11434',env),false);
 assert.equal(isAllowedRuntimeUrl('http://169.254.169.254',env),false);
 assert.equal(isAllowedRuntimeUrl('http://owner:password@127.0.0.1:11434',env),false);
});
