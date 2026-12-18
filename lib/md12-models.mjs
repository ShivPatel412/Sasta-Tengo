import { z } from 'zod';
import { generationFrames, maxGenerationChars, readLines } from './ai-stream.mjs';
import { HttpError, query, transaction } from './db.mjs';
import { dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';
import { collectorHealth, resourceSnapshot } from './backend-monitoring.mjs';
import { storedSnapshot } from './control-feed.mjs';

export const providerTypes = ['llama_cpp', 'ollama', 'openai_local', 'external_optional'];
export const availabilityStates = ['installed', 'available_remotely', 'unavailable', 'unknown'];
export const reviewStatuses = ['pending', 'passed', 'needs_work', 'failed'];

export const validModelId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const optionalPositiveId = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional();

const activeRuntimeConcurrency = new Map();

function localRuntimeTarget(rawUrl, env) {
  try {
    const url = new URL(rawUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    if (['127.0.0.1', '[::1]'].includes(url.hostname)) return url;
    const octets = url.hostname.split('.').map(Number);
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return null;
    const [first, second] = octets;
    const privateAddress = first === 10 || first === 172 && second >= 16 && second <= 31 || first === 192 && second === 168;
    const origins = String(env.AI_RUNTIME_ALLOWLIST || '').split(',').map(value => value.trim());
    return privateAddress && origins.includes(url.origin) ? url : null;
  } catch {
    return null;
  }
}
export function isAllowedRuntimeUrl(rawUrl, env = process.env) {
  return Boolean(localRuntimeTarget(rawUrl, env));
}

export const runtimeCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  provider_type: z.enum(providerTypes).default('ollama'),
  endpoint_url: z.string().trim().max(512).default(''),
  is_enabled: z.boolean().default(false),
  allowlisted: z.boolean().default(false),
  is_paid_external: z.boolean().default(false),
  health_status: z.enum(availabilityStates).default('unknown'),
  max_concurrency: z.number().int().min(1).max(4).default(1),
  timeout_ms: z.number().int().min(1000).max(30000).default(15000),
  notes: z.string().trim().max(500).default('')
}).strict();

export const modelCreateSchema = z.object({
  runtime_id: optionalPositiveId,
  name: z.string().trim().min(1).max(160),
  version_tag: z.string().trim().max(80).default(''),
  architecture: z.string().trim().max(80).default(''),
  parameter_size: z.string().trim().max(40).default(''),
  quantization: z.string().trim().max(40).default(''),
  license: z.string().trim().max(80).default(''),
  source: z.string().trim().max(255).default(''),
  availability: z.enum(availabilityStates).default('unknown'),
  est_vram_mib: z.number().int().min(0).max(1048576).nullable().default(null),
  est_ram_mib: z.number().int().min(0).max(1048576).nullable().default(null),
  measured_vram_mib: z.number().int().min(0).max(1048576).nullable().default(null),
  measured_tps: z.number().min(0).max(100000).nullable().default(null),
  rtx3080_verified: z.boolean().default(false),
  idea_id: optionalPositiveId,
  kb_document_id: optionalPositiveId,
  notes: z.string().trim().max(10000).default('')
}).strict();

export const modelUpdateSchema = z.object({
  runtime_id: optionalPositiveId,
  name: z.string().trim().min(1).max(160).optional(),
  version_tag: z.string().trim().max(80).optional(),
  architecture: z.string().trim().max(80).optional(),
  parameter_size: z.string().trim().max(40).optional(),
  quantization: z.string().trim().max(40).optional(),
  license: z.string().trim().max(80).optional(),
  source: z.string().trim().max(255).optional(),
  availability: z.enum(availabilityStates).optional(),
  est_vram_mib: z.number().int().min(0).max(1048576).nullable().optional(),
  est_ram_mib: z.number().int().min(0).max(1048576).nullable().optional(),
  measured_vram_mib: z.number().int().min(0).max(1048576).nullable().optional(),
  measured_tps: z.number().min(0).max(100000).nullable().optional(),
  rtx3080_verified: z.boolean().optional(),
  idea_id: optionalPositiveId,
  kb_document_id: optionalPositiveId,
  notes: z.string().trim().max(10000).optional(),
  version: z.number().int().positive()
}).strict();

export const playgroundRunSchema = z.object({
  model_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]),
  prompt_id: optionalPositiveId,
  prompt_text: z.string().trim().min(1).max(16000),
  temperature: z.number().min(0).max(2).default(0.3),
  max_tokens: z.number().int().min(1).max(2048).default(256),
  top_p: z.number().min(0.05).max(1).default(0.9),
  stream: z.boolean().default(false)
}).strict();

export const benchmarkCreateSchema = z.object({
  model_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]),
  name: z.string().trim().min(1).max(160),
  dataset_name: z.string().trim().max(120).default('synthetic'),
  prompt_count: z.number().int().min(1).max(1000).default(1),
  avg_latency_ms: z.number().int().min(0).max(3600000).default(0),
  tokens_per_sec: z.number().min(0).max(100000).nullable().default(null),
  output_chars: z.number().int().min(0).max(10000000).default(0),
  peak_vram_mib: z.number().int().min(0).max(1048576).nullable().default(null),
  notes: z.string().trim().max(1000).default('')
}).strict();

export const evaluationCreateSchema = z.object({
  model_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]),
  run_id: optionalPositiveId,
  criteria: z.string().trim().min(1).max(255),
  dataset_label: z.string().trim().max(120).default('synthetic'),
  input_text: z.string().trim().min(1).max(8000),
  expected_answer: z.string().trim().max(8000).default(''),
  actual_output: z.string().trim().max(24000).default(''),
  score: z.number().int().min(1).max(5).nullable().default(null),
  human_review_notes: z.string().trim().max(1000).default(''),
  reviewer_status: z.enum(reviewStatuses).default('pending')
}).strict();

export function createRuntimeAdapter(providerType) {
  if (providerType === 'llama_cpp') {
    return {
      provider: 'llama_cpp',
      probePath: '/v1/models',
      generatePath: '/completion',
      formatPayload(prompt, settings) {
        return { prompt, n_predict: settings.max_tokens, temperature: settings.temperature, top_p: settings.top_p, stream: Boolean(settings.stream) };
      },
      extractText(json) {
        return String(json?.content || json?.choices?.[0]?.text || json?.choices?.[0]?.message?.content || '');
      }
    };
  }
  if (providerType === 'ollama') {
    return {
      provider: 'ollama',
      probePath: '/api/tags',
      generatePath: '/api/generate',
      formatPayload(prompt, settings, modelName) {
        return { model: modelName, prompt, stream: Boolean(settings.stream), options: { num_predict: settings.max_tokens, temperature: settings.temperature, top_p: settings.top_p } };
      },
      extractText(json) {
        return String(json?.response || json?.message?.content || '');
      }
    };
  }
  if (providerType === 'openai_local') {
    return {
      provider: 'openai_local',
      probePath: '/v1/models',
      generatePath: '/v1/chat/completions',
      formatPayload(prompt, settings, modelName) {
        return {
          model: modelName,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: settings.max_tokens,
          temperature: settings.temperature,
          top_p: settings.top_p,
          stream: Boolean(settings.stream),
          ...(settings.stream ? { stream_options: { include_usage: true } } : {})
        };
      },
      extractText(json) {
        return String(json?.choices?.[0]?.message?.content || '');
      }
    };
  }
  return {
    provider: 'external_optional',
    probePath: '/v1/models',
    generatePath: '/v1/chat/completions',
    formatPayload(prompt, settings, modelName) {
      return { model: modelName, messages: [{ role: 'user', content: prompt }], max_tokens: settings.max_tokens };
    },
    extractText(json) {
      return String(json?.choices?.[0]?.message?.content || '');
    }
  };
}

export function evaluateCompatibility(model, hardware) {
  const estVram = model.est_vram_mib !== null && model.est_vram_mib !== undefined ? Number(model.est_vram_mib) : null;
  const measuredVram = model.measured_vram_mib !== null && model.measured_vram_mib !== undefined ? Number(model.measured_vram_mib) : null;
  const gpuTotal = hardware?.gpu?.total_mib ?? null;
  const verifiedFit = Boolean(model.rtx3080_verified) && measuredVram !== null;
  return {
    estimated_vram_mib: estVram,
    estimated_ram_mib: model.est_ram_mib !== null && model.est_ram_mib !== undefined ? Number(model.est_ram_mib) : null,
    measured_vram_mib: measuredVram,
    measured_tps: model.measured_tps !== null && model.measured_tps !== undefined ? Number(model.measured_tps) : null,
    rtx3080_verified: verifiedFit,
    evidence_status: verifiedFit ? 'verified_measured' : (estVram !== null ? 'estimate_only_unverified' : 'unknown'),
    warning: verifiedFit
      ? 'Verified by measured runtime telemetry.'
      : 'Compatibility on RTX 3080 (10 GB) is unverified without a measured local runtime test.'
        + (gpuTotal !== null ? ` Current reported total VRAM: ${gpuTotal} MiB.` : '')
  };
}

function formatRuntime(row) {
  return {
    id: String(row.id),
    name: row.name,
    provider_type: row.provider_type,
    endpoint_url: row.endpoint_url,
    is_enabled: Boolean(row.is_enabled),
    allowlisted: Boolean(row.allowlisted),
    is_paid_external: Boolean(row.is_paid_external),
    health_status: row.health_status,
    max_concurrency: Number(row.max_concurrency),
    timeout_ms: Number(row.timeout_ms),
    notes: row.notes,
    last_checked_at: row.last_checked_at,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatModel(row, hardware) {
  return {
    id: String(row.id),
    runtime_id: row.runtime_id ? String(row.runtime_id) : null,
    runtime_name: row.runtime_name || '',
    runtime_provider: row.runtime_provider || '',
    name: row.name,
    version_tag: row.version_tag,
    architecture: row.architecture,
    parameter_size: row.parameter_size,
    quantization: row.quantization,
    license: row.license,
    source: row.source,
    availability: row.availability,
    est_vram_mib: row.est_vram_mib !== null && row.est_vram_mib !== undefined ? Number(row.est_vram_mib) : null,
    est_ram_mib: row.est_ram_mib !== null && row.est_ram_mib !== undefined ? Number(row.est_ram_mib) : null,
    measured_vram_mib: row.measured_vram_mib !== null && row.measured_vram_mib !== undefined ? Number(row.measured_vram_mib) : null,
    measured_tps: row.measured_tps !== null && row.measured_tps !== undefined ? Number(row.measured_tps) : null,
    rtx3080_verified: Boolean(row.rtx3080_verified),
    compatibility: evaluateCompatibility(row, hardware),
    idea_id: row.idea_id ? String(row.idea_id) : null,
    idea_title: row.idea_title || '',
    kb_document_id: row.kb_document_id ? String(row.kb_document_id) : null,
    kb_document_title: row.kb_document_title || '',
    notes: row.notes,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export async function inspectVerifiedHardware({ readSnapshot = storedSnapshot } = {}) {
  const resources = resourceSnapshot();
  let snap = null;
  try { snap = await readSnapshot(); } catch { snap = null; }
  const col = collectorHealth(snap);
  const gpuUsed = col.gpu?.used_mib ?? null;
  const gpuTotal = col.gpu?.total_mib ?? null;
  const gpuBusyRatio = (gpuUsed !== null && gpuTotal && gpuTotal > 0) ? (gpuUsed / gpuTotal) : null;
  return {
    source: col.fresh ? 'verified_collector_snapshot' : 'container_runtime_only_gpu_unavailable',
    gpu: {
      fresh: col.fresh,
      available: col.gpu?.available === true,
      used_mib: gpuUsed,
      total_mib: gpuTotal,
      busy_guard_triggered: Boolean(col.fresh && gpuBusyRatio !== null && gpuBusyRatio >= 0.8),
      updated_at: col.updated
    },
    ram: {
      total_bytes: resources.memory.reported_os_total,
      free_bytes: resources.memory.reported_os_free,
      scope: resources.scope
    },
    cpu: resources.cpu
  };
}

export async function getModelLabOverview(owner, { run = query, readSnapshot = storedSnapshot } = {}) {
  const [modelsCount] = await run(dialectSql(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(availability = 'installed'), 0) AS installed,
      COALESCE(SUM(availability = 'available_remotely'), 0) AS remote_available,
      COALESCE(SUM(availability = 'unavailable'), 0) AS unavailable,
      COALESCE(SUM(availability = 'unknown'), 0) AS unknown_state
    FROM next_ai_models WHERE owner_id = ?
  `, `
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE availability = 'installed') AS installed,
      COUNT(*) FILTER (WHERE availability = 'available_remotely') AS remote_available,
      COUNT(*) FILTER (WHERE availability = 'unavailable') AS unavailable,
      COUNT(*) FILTER (WHERE availability = 'unknown') AS unknown_state
    FROM next_ai_models WHERE owner_id = $1
  `), [owner]);

  const [usage] = await run(dialectSql(`
    SELECT
      COUNT(*) AS total_runs,
      COALESCE(SUM(status = 'completed'), 0) AS completed_runs,
      COALESCE(SUM(status = 'cancelled'), 0) AS cancelled_runs,
      COALESCE(SUM(status = 'blocked'), 0) AS blocked_runs,
      COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS total_tokens,
      COALESCE(SUM(latency_ms), 0) AS total_duration_ms
    FROM next_ai_runs WHERE owner_id = ?
  `, `
    SELECT
      COUNT(*) AS total_runs,
      COUNT(*) FILTER (WHERE status = 'completed') AS completed_runs,
      COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled_runs,
      COUNT(*) FILTER (WHERE status = 'blocked') AS blocked_runs,
      COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS total_tokens,
      COALESCE(SUM(latency_ms), 0) AS total_duration_ms
    FROM next_ai_runs WHERE owner_id = $1
  `), [owner]);

  const runtimes = await run(dialectSql(
    'SELECT * FROM next_ai_runtimes WHERE owner_id=? ORDER BY id ASC',
    'SELECT * FROM next_ai_runtimes WHERE owner_id=$1 ORDER BY id ASC'
  ), [owner]);
  const hardware = await inspectVerifiedHardware({ readSnapshot });

  return {
    metrics: {
      total_models: Number(modelsCount?.total || 0),
      installed: Number(modelsCount?.installed || 0),
      available_remotely: Number(modelsCount?.remote_available || 0),
      unavailable: Number(modelsCount?.unavailable || 0),
      unknown: Number(modelsCount?.unknown_state || 0)
    },
    usage: {
      total_runs: Number(usage?.total_runs || 0),
      completed_runs: Number(usage?.completed_runs || 0),
      cancelled_runs: Number(usage?.cancelled_runs || 0),
      blocked_runs: Number(usage?.blocked_runs || 0),
      total_tokens: Number(usage?.total_tokens || 0),
      total_duration_ms: Number(usage?.total_duration_ms || 0)
    },
    runtimes: runtimes.map(formatRuntime),
    hardware
  };
}

export async function listModelsAndRuntimes(owner, url, { run = query, readSnapshot = storedSnapshot } = {}) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 160);
  const availability = (sp.get('availability') || '').trim();
  const hardware = await inspectVerifiedHardware({ readSnapshot });

  const wb = whereBuilder(pg);
  wb.add('m.owner_id = ?', p => `m.owner_id = ${p}`, owner);
  if (availability && availability !== 'all') {
    if (!availabilityStates.includes(availability)) throw new HttpError(400, 'Invalid availability filter.');
    wb.add('m.availability = ?', p => `m.availability = ${p}`, availability);
  }
  if (search) {
    const pat = `%${search}%`;
    wb.add(
      '(m.name LIKE ? OR m.architecture LIKE ? OR m.quantization LIKE ? OR m.source LIKE ?)',
      (p1, p2, p3, p4) => `(m.name ILIKE ${p1} OR m.architecture ILIKE ${p2} OR COALESCE(m.quantization, '') ILIKE ${p3} OR COALESCE(m.source, '') ILIKE ${p4})`,
      pat, pat, pat, pat
    );
  }

  const [models, runtimes, runs, benchmarks, evaluations, ideas, docs] = await Promise.all([
    run(`
      SELECT m.*, r.name AS runtime_name, r.provider_type AS runtime_provider,
             i.title AS idea_title, d.title AS kb_document_title
      FROM next_ai_models m
      LEFT JOIN next_ai_runtimes r ON r.id = m.runtime_id AND r.owner_id = m.owner_id
      LEFT JOIN next_ideas i ON i.id = m.idea_id AND i.owner_id = m.owner_id
      LEFT JOIN next_kb_documents d ON d.id = m.kb_document_id AND d.owner_id = m.owner_id
      ${wb.where()}
      ORDER BY m.updated_at DESC, m.id DESC
      LIMIT 100
    `, wb.values),
    run(dialectSql('SELECT * FROM next_ai_runtimes WHERE owner_id=? ORDER BY id DESC', 'SELECT * FROM next_ai_runtimes WHERE owner_id=$1 ORDER BY id DESC'), [owner]),
    run(dialectSql('SELECT r.*, m.name AS model_name FROM next_ai_runs r JOIN next_ai_models m ON m.id=r.model_id AND m.owner_id=r.owner_id WHERE r.owner_id=? ORDER BY r.id DESC LIMIT 40', 'SELECT r.*, m.name AS model_name FROM next_ai_runs r JOIN next_ai_models m ON m.id=r.model_id AND m.owner_id=r.owner_id WHERE r.owner_id=$1 ORDER BY r.id DESC LIMIT 40'), [owner]),
    run(dialectSql('SELECT b.*, m.name AS model_name FROM next_ai_benchmarks b JOIN next_ai_models m ON m.id=b.model_id AND m.owner_id=b.owner_id WHERE b.owner_id=? ORDER BY b.id DESC LIMIT 40', 'SELECT b.*, m.name AS model_name FROM next_ai_benchmarks b JOIN next_ai_models m ON m.id=b.model_id AND m.owner_id=b.owner_id WHERE b.owner_id=$1 ORDER BY b.id DESC LIMIT 40'), [owner]),
    run(dialectSql('SELECT e.*, m.name AS model_name FROM next_ai_evaluations e JOIN next_ai_models m ON m.id=e.model_id AND m.owner_id=e.owner_id WHERE e.owner_id=? ORDER BY e.id DESC LIMIT 40', 'SELECT e.*, m.name AS model_name FROM next_ai_evaluations e JOIN next_ai_models m ON m.id=e.model_id AND m.owner_id=e.owner_id WHERE e.owner_id=$1 ORDER BY e.id DESC LIMIT 40'), [owner]),
    run(dialectSql('SELECT id, title FROM next_ideas WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title FROM next_ideas WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => []),
    run(dialectSql('SELECT id, title FROM next_kb_documents WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title FROM next_kb_documents WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => [])
  ]);

  return {
    models: models.map(m => formatModel(m, hardware)),
    runtimes: runtimes.map(formatRuntime),
    runs: runs.map(r => ({ ...r, id: String(r.id), model_id: String(r.model_id), latency_ms: Number(r.latency_ms), prompt_tokens: Number(r.prompt_tokens), completion_tokens: Number(r.completion_tokens), tokens_per_sec: r.tokens_per_sec !== null ? Number(r.tokens_per_sec) : null })),
    benchmarks: benchmarks.map(b => ({ ...b, id: String(b.id), model_id: String(b.model_id), tokens_per_sec: b.tokens_per_sec !== null ? Number(b.tokens_per_sec) : null })),
    evaluations: evaluations.map(e => ({ ...e, id: String(e.id), model_id: String(e.model_id), version: Number(e.version) })),
    available_ideas: ideas.map(i => ({ id: String(i.id), title: i.title })),
    available_docs: docs.map(d => ({ id: String(d.id), title: d.title })),
    hardware
  };
}

export async function createRuntime(owner, rawInput, { run = query, env = process.env } = {}) {
  const pg = isPg(env);
  const input = runtimeCreateSchema.parse(rawInput);
  if (input.is_paid_external) {
    throw new HttpError(403, 'Paid external AI providers are disabled by policy.');
  }
  if (input.allowlisted && !isAllowedRuntimeUrl(input.endpoint_url, env)) {
    throw new HttpError(400, 'Endpoint URL is not in the permitted local/runtime allowlist.');
  }
  const res = await run(dialectSql(`
    INSERT INTO next_ai_runtimes (
      owner_id, name, provider_type, endpoint_url, is_enabled, allowlisted, is_paid_external,
      health_status, max_concurrency, timeout_ms, notes, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_ai_runtimes (
      owner_id, name, provider_type, endpoint_url, is_enabled, allowlisted, is_paid_external,
      health_status, max_concurrency, timeout_ms, notes, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8, $9, $10, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `, env), [
    owner, input.name, input.provider_type, input.endpoint_url,
    pg ? Boolean(input.is_enabled) : (input.is_enabled ? 1 : 0),
    pg ? Boolean(input.allowlisted) : (input.allowlisted ? 1 : 0),
    input.health_status, input.max_concurrency, input.timeout_ms, input.notes
  ]);
  const [row] = await run(dialectSql(
    'SELECT * FROM next_ai_runtimes WHERE id=? AND owner_id=?',
    'SELECT * FROM next_ai_runtimes WHERE id=$1 AND owner_id=$2',
    env
  ), [insertedId(res, pg), owner]);
  return { runtime: formatRuntime(row) };
}

export async function probeRuntime(owner, runtimeId, { run = query, fetchImpl = fetch, env = process.env } = {}) {
  if (!validModelId(String(runtimeId))) throw new HttpError(404, 'Runtime not found.');
  const rows = await run(dialectSql(
    'SELECT * FROM next_ai_runtimes WHERE id=? AND owner_id=?',
    'SELECT * FROM next_ai_runtimes WHERE id=$1 AND owner_id=$2',
    env
  ), [runtimeId, owner]);
  if (!rows.length) throw new HttpError(404, 'Runtime not found.');
  const rt = rows[0];
  if (!rt.allowlisted || !isAllowedRuntimeUrl(rt.endpoint_url, env)) {
    await run(dialectSql(
      "UPDATE next_ai_runtimes SET health_status='unavailable', last_checked_at=UTC_TIMESTAMP(), updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?",
      "UPDATE next_ai_runtimes SET health_status='unavailable', last_checked_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND owner_id=$2",
      env
    ), [runtimeId, owner]);
    throw new HttpError(400, 'Runtime endpoint is not allowlisted for probing.');
  }
  const adapter = createRuntimeAdapter(rt.provider_type);
  const target = new URL(adapter.probePath, localRuntimeTarget(rt.endpoint_url, env)).toString();
  let status = 'unavailable';
  let discovered = [];
  let detail = '';
  try {
    const res = await fetchImpl(target, { redirect:'error', signal: AbortSignal.timeout(Math.min(5000, Number(rt.timeout_ms || 3000))) });
    if (res.ok) {
      status = 'installed';
      const body = await res.json().catch(() => ({}));
      const items = Array.isArray(body.models) ? body.models : (Array.isArray(body.data) ? body.data : []);
      discovered = items.slice(0, 20).map(m => String(m.name || m.id || 'unknown'));
      detail = `Reachable (${discovered.length} model entry(ies) reported).`;
    } else {
      detail = `HTTP ${res.status}`;
    }
  } catch (err) {
    status = 'unavailable';
    detail = err?.name === 'TimeoutError' ? 'Probe timed out cleanly.' : 'Local runtime not reachable.';
  }
  await run(dialectSql(
    'UPDATE next_ai_runtimes SET health_status=?, last_checked_at=UTC_TIMESTAMP(), updated_at=UTC_TIMESTAMP() WHERE id=? AND owner_id=?',
    'UPDATE next_ai_runtimes SET health_status=$1, last_checked_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND owner_id=$3',
    env
  ), [status, runtimeId, owner]);
  const [updated] = await run(dialectSql(
    'SELECT * FROM next_ai_runtimes WHERE id=? AND owner_id=?',
    'SELECT * FROM next_ai_runtimes WHERE id=$1 AND owner_id=$2',
    env
  ), [runtimeId, owner]);
  return { runtime: formatRuntime(updated), discovered, detail };
}

export async function createModelRecord(owner, rawInput, { run = query, readSnapshot = storedSnapshot } = {}) {
  const pg = isPg();
  const input = modelCreateSchema.parse(rawInput);
  if (input.runtime_id) {
    const r = await run(dialectSql('SELECT id FROM next_ai_runtimes WHERE id=? AND owner_id=?', 'SELECT id FROM next_ai_runtimes WHERE id=$1 AND owner_id=$2'), [input.runtime_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced runtime not found.');
  }
  if (input.idea_id) {
    const r = await run(dialectSql('SELECT id FROM next_ideas WHERE id=? AND owner_id=?', 'SELECT id FROM next_ideas WHERE id=$1 AND owner_id=$2'), [input.idea_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced idea not found.');
  }
  if (input.kb_document_id) {
    const r = await run(dialectSql('SELECT id FROM next_kb_documents WHERE id=? AND owner_id=?', 'SELECT id FROM next_kb_documents WHERE id=$1 AND owner_id=$2'), [input.kb_document_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced knowledge document not found.');
  }
  // Enforce evidence rule: cannot mark rtx3080_verified=true without measured_vram_mib
  const verified = Boolean(input.rtx3080_verified && input.measured_vram_mib !== null);

  const res = await run(dialectSql(`
    INSERT INTO next_ai_models (
      owner_id, runtime_id, name, version_tag, architecture, parameter_size, quantization, license, source,
      availability, est_vram_mib, est_ram_mib, measured_vram_mib, measured_tps, rtx3080_verified,
      idea_id, kb_document_id, notes, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_ai_models (
      owner_id, runtime_id, name, version_tag, architecture, parameter_size, quantization, license, source,
      availability, est_vram_mib, est_ram_mib, measured_vram_mib, measured_tps, rtx3080_verified,
      idea_id, kb_document_id, notes, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, input.runtime_id ? String(input.runtime_id) : null,
    input.name, input.version_tag, input.architecture, input.parameter_size, input.quantization,
    input.license, input.source, input.availability, input.est_vram_mib, input.est_ram_mib,
    input.measured_vram_mib, input.measured_tps, pg ? verified : (verified ? 1 : 0),
    input.idea_id ? String(input.idea_id) : null,
    input.kb_document_id ? String(input.kb_document_id) : null,
    input.notes
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_models WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  const hardware = await inspectVerifiedHardware({ readSnapshot });
  return { model: formatModel(row, hardware) };
}

export async function updateModelRecord(owner, modelId, rawInput, { run = query, readSnapshot = storedSnapshot } = {}) {
  const pg = isPg();
  if (!validModelId(String(modelId))) throw new HttpError(404, 'Model not found.');
  const input = modelUpdateSchema.parse(rawInput);
  const rows = await run(dialectSql('SELECT * FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_models WHERE id=$1 AND owner_id=$2'), [modelId, owner]);
  if (!rows.length) throw new HttpError(404, 'Model not found.');
  const current = rows[0];
  if (Number(current.version) !== input.version) {
    throw new HttpError(409, 'Version conflict on model record.');
  }
  const nextMeasuredVram = input.measured_vram_mib === undefined ? current.measured_vram_mib : input.measured_vram_mib;
  const nextVerified = input.rtx3080_verified === undefined
    ? Boolean(current.rtx3080_verified && nextMeasuredVram !== null)
    : Boolean(input.rtx3080_verified && nextMeasuredVram !== null);

  await run(dialectSql(`
    UPDATE next_ai_models SET
      runtime_id = ?, name = ?, version_tag = ?, architecture = ?, parameter_size = ?, quantization = ?,
      license = ?, source = ?, availability = ?, est_vram_mib = ?, est_ram_mib = ?,
      measured_vram_mib = ?, measured_tps = ?, rtx3080_verified = ?,
      idea_id = ?, kb_document_id = ?, notes = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND owner_id = ? AND version = ?
  `, `
    UPDATE next_ai_models SET
      runtime_id = $1, name = $2, version_tag = $3, architecture = $4, parameter_size = $5, quantization = $6,
      license = $7, source = $8, availability = $9, est_vram_mib = $10, est_ram_mib = $11,
      measured_vram_mib = $12, measured_tps = $13, rtx3080_verified = $14,
      idea_id = $15, kb_document_id = $16, notes = $17, version = version + 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = $18 AND owner_id = $19 AND version = $20
  `), [
    input.runtime_id === undefined ? current.runtime_id : (input.runtime_id ? String(input.runtime_id) : null),
    input.name ?? current.name,
    input.version_tag ?? current.version_tag,
    input.architecture ?? current.architecture,
    input.parameter_size ?? current.parameter_size,
    input.quantization ?? current.quantization,
    input.license ?? current.license,
    input.source ?? current.source,
    input.availability ?? current.availability,
    input.est_vram_mib === undefined ? current.est_vram_mib : input.est_vram_mib,
    input.est_ram_mib === undefined ? current.est_ram_mib : input.est_ram_mib,
    nextMeasuredVram,
    input.measured_tps === undefined ? current.measured_tps : input.measured_tps,
    pg ? nextVerified : (nextVerified ? 1 : 0),
    input.idea_id === undefined ? current.idea_id : (input.idea_id ? String(input.idea_id) : null),
    input.kb_document_id === undefined ? current.kb_document_id : (input.kb_document_id ? String(input.kb_document_id) : null),
    input.notes ?? current.notes,
    modelId, owner, input.version
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_models WHERE id=$1 AND owner_id=$2'), [modelId, owner]);
  const hardware = await inspectVerifiedHardware({ readSnapshot });
  return { model: formatModel(row, hardware) };
}

export async function executePlaygroundRun(
  owner,
  rawInput,
  { run = query, fetchImpl = fetch, readSnapshot = storedSnapshot, env = process.env, signal = null, onDelta } = {}
) {
  const pg = isPg(env);
  const input = playgroundRunSchema.parse(rawInput);
  const models = await run(dialectSql('SELECT * FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_models WHERE id=$1 AND owner_id=$2', env), [String(input.model_id), owner]);
  if (!models.length) throw new HttpError(404, 'Selected model not found.');
  const model = models[0];
  if (!model.runtime_id) {
    throw new HttpError(400, 'Model has no configured runtime endpoint. Attach an allowlisted local runtime first.');
  }
  const rts = await run(dialectSql('SELECT * FROM next_ai_runtimes WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_runtimes WHERE id=$1 AND owner_id=$2', env), [model.runtime_id, owner]);
  if (!rts.length) throw new HttpError(404, 'Configured runtime not found.');
  const runtime = rts[0];

  if (runtime.is_paid_external || runtime.provider_type === 'external_optional') {
    throw new HttpError(403, 'External or paid model execution is disabled without separate approval.');
  }
  if (!runtime.is_enabled || !runtime.allowlisted || !isAllowedRuntimeUrl(runtime.endpoint_url, env)) {
    throw new HttpError(403, 'Runtime endpoint is disabled or not in the permitted allowlist.');
  }

  // GPU resource protection check
  const hw = await inspectVerifiedHardware({ readSnapshot });
  if (hw.gpu.busy_guard_triggered) {
    await run(dialectSql(`
      INSERT INTO next_ai_runs (owner_id, model_id, runtime_id, prompt_id, prompt_text, settings, status, response_text, latency_ms, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'blocked', '', 0, 'GPU VRAM busy threshold reached (>=80%); generation blocked to protect Gaming V7 workload.', UTC_TIMESTAMP())
    `, `
      INSERT INTO next_ai_runs (owner_id, model_id, runtime_id, prompt_id, prompt_text, settings, status, response_text, latency_ms, error_message, created_at)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'blocked', '', 0, 'GPU VRAM busy threshold reached (>=80%); generation blocked to protect Gaming V7 workload.', CURRENT_TIMESTAMP)
    `, env), [owner, model.id, runtime.id, input.prompt_id ? String(input.prompt_id) : null, input.prompt_text, JSON.stringify({ temperature: input.temperature, max_tokens: input.max_tokens })]);
    throw new HttpError(503, 'GPU memory busy (>=80%); generation paused to protect active GPU workloads.');
  }

  // Per-runtime concurrency guard
  const target = localRuntimeTarget(runtime.endpoint_url, env);
  const rtKey = target.origin;
  const inFlight = activeRuntimeConcurrency.get(rtKey) || 0;
  if (inFlight >= Number(runtime.max_concurrency || 1)) {
    throw new HttpError(429, 'Runtime concurrency limit reached. Wait for the active generation to finish.');
  }
  activeRuntimeConcurrency.set(rtKey, inFlight + 1);

  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), Number(runtime.timeout_ms || 15000));
  const cancel = () => controller.abort('client_cancelled');
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  let output = '';

  try {
    const adapter = createRuntimeAdapter(runtime.provider_type);
    const targetUrl = new URL(adapter.generatePath, target).toString();
    const res = await fetchImpl(targetUrl, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(adapter.formatPayload(input.prompt_text, input, model.name)),
      signal: controller.signal
    });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new HttpError(502, `Local runtime returned HTTP ${res.status}.`);
    }
    let promptTokens = 0;
    let completionTokens = 0;
    function append(text) {
      if (typeof text !== 'string' || !text) return;
      if (output.length + text.length > maxGenerationChars) throw new HttpError(502, 'Runtime output size limit reached.');
      output += text;
      onDelta?.(text);
    }
    function recordUsage(data) {
      const prompt = data.usage?.prompt_tokens ?? data.prompt_eval_count ?? data.tokens_evaluated ?? data.timings?.prompt_n;
      const completion = data.usage?.completion_tokens ?? data.eval_count ?? data.tokens_predicted ?? data.timings?.predicted_n;
      if (Number.isSafeInteger(prompt) && prompt >= 0 && prompt <= 10000000) promptTokens = prompt;
      if (Number.isSafeInteger(completion) && completion >= 0 && completion <= 10000000) completionTokens = completion;
    }
    if (input.stream) {
      for await (const frame of generationFrames(res.body, runtime.provider_type, controller.signal)) {
        append(frame.choices?.[0]?.delta?.content ?? frame.content ?? frame.response);
        recordUsage(frame);
      }
    } else {
      let json = '';
      for await (const line of readLines(res.body, undefined, controller.signal)) json += line;
      const data = JSON.parse(json);
      append(adapter.extractText(data));
      recordUsage(data);
    }
    controller.signal.throwIfAborted();
    clearTimeout(timer);
    const latency = Math.max(1, Math.round(performance.now() - started));
    const tps = completionTokens ? Math.min(999999.99, Number(((completionTokens * 1000) / latency).toFixed(2))) : null;

    const ins = await run(dialectSql(`
      INSERT INTO next_ai_runs (
        owner_id, model_id, runtime_id, prompt_id, prompt_text, settings,
        status, response_text, latency_ms, prompt_tokens, completion_tokens, tokens_per_sec, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, '', UTC_TIMESTAMP())
    `, `
      INSERT INTO next_ai_runs (
        owner_id, model_id, runtime_id, prompt_id, prompt_text, settings,
        status, response_text, latency_ms, prompt_tokens, completion_tokens, tokens_per_sec, error_message, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'completed', $7, $8, $9, $10, $11, '', CURRENT_TIMESTAMP)
      RETURNING id
    `, env), [
      owner, model.id, runtime.id, input.prompt_id ? String(input.prompt_id) : null,
      input.prompt_text, JSON.stringify({ temperature: input.temperature, max_tokens: input.max_tokens, top_p: input.top_p }),
      output, latency, promptTokens, completionTokens, tps
    ]);
    const [row] = await run(dialectSql('SELECT * FROM next_ai_runs WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_runs WHERE id=$1 AND owner_id=$2', env), [insertedId(ins, pg), owner]);
    return { run: { ...row, id: String(row.id), model_id: String(row.model_id), latency_ms: Number(row.latency_ms), tokens_per_sec: tps } };
  } catch (err) {
    const latency = Math.max(1, Math.round(performance.now() - started));
    const cancelled = controller.signal.reason === 'client_cancelled';
    const timedOut = controller.signal.reason === 'timeout';
    const status = cancelled ? 'cancelled' : 'error';
    const msg = cancelled ? 'Generation cancelled.' : timedOut ? 'Generation timed out.' : err instanceof HttpError ? err.message : 'Runtime invocation failed.';
    await run(dialectSql(`
      INSERT INTO next_ai_runs (owner_id, model_id, runtime_id, prompt_id, prompt_text, settings, status, response_text, latency_ms, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
    `, `
      INSERT INTO next_ai_runs (owner_id, model_id, runtime_id, prompt_id, prompt_text, settings, status, response_text, latency_ms, error_message, created_at)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, CURRENT_TIMESTAMP)
    `, env), [owner, model.id, runtime.id, input.prompt_id ? String(input.prompt_id) : null, input.prompt_text, JSON.stringify({ max_tokens: input.max_tokens }), status, output, latency, msg]);
    throw new HttpError(cancelled ? 499 : timedOut ? 504 : err instanceof HttpError ? err.status : 503, msg);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    const cur = activeRuntimeConcurrency.get(rtKey) || 1;
    if (cur <= 1) activeRuntimeConcurrency.delete(rtKey);
    else activeRuntimeConcurrency.set(rtKey, cur - 1);
  }
}

export async function createBenchmarkRecord(owner, rawInput, run = query) {
  const pg = isPg();
  const input = benchmarkCreateSchema.parse(rawInput);
  const m = await run(dialectSql('SELECT id FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT id FROM next_ai_models WHERE id=$1 AND owner_id=$2'), [String(input.model_id), owner]);
  if (!m.length) throw new HttpError(404, 'Model not found.');
  const res = await run(dialectSql(`
    INSERT INTO next_ai_benchmarks (
      owner_id, model_id, name, dataset_name, prompt_count, avg_latency_ms, tokens_per_sec, output_chars, peak_vram_mib, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_ai_benchmarks (
      owner_id, model_id, name, dataset_name, prompt_count, avg_latency_ms, tokens_per_sec, output_chars, peak_vram_mib, notes, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, String(input.model_id), input.name, input.dataset_name, input.prompt_count, input.avg_latency_ms, input.tokens_per_sec, input.output_chars, input.peak_vram_mib, input.notes]);
  const [row] = await run(dialectSql('SELECT * FROM next_ai_benchmarks WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_benchmarks WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { benchmark: { ...row, id: String(row.id), model_id: String(row.model_id) } };
}

export async function createEvaluationRecord(owner, rawInput, run = query) {
  const pg = isPg();
  const input = evaluationCreateSchema.parse(rawInput);
  const m = await run(dialectSql('SELECT id FROM next_ai_models WHERE id=? AND owner_id=?', 'SELECT id FROM next_ai_models WHERE id=$1 AND owner_id=$2'), [String(input.model_id), owner]);
  if (!m.length) throw new HttpError(404, 'Model not found.');
  const res = await run(dialectSql(`
    INSERT INTO next_ai_evaluations (
      owner_id, model_id, run_id, criteria, dataset_label, input_text, expected_answer, actual_output, score, human_review_notes, reviewer_status, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_ai_evaluations (
      owner_id, model_id, run_id, criteria, dataset_label, input_text, expected_answer, actual_output, score, human_review_notes, reviewer_status, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, String(input.model_id), input.run_id ? String(input.run_id) : null,
    input.criteria, input.dataset_label, input.input_text, input.expected_answer,
    input.actual_output, input.score, input.human_review_notes, input.reviewer_status
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_ai_evaluations WHERE id=? AND owner_id=?', 'SELECT * FROM next_ai_evaluations WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { evaluation: { ...row, id: String(row.id), model_id: String(row.model_id), version: Number(row.version) } };
}
