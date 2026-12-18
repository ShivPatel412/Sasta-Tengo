import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, isPg, parseUtcMs, whereBuilder } from './dialect-sql.mjs';
import { beginExecution, recordExecution, retryDecision, retryExecution, workflowHealth } from './automation-executions.mjs';
import { storedSnapshot } from './control-feed.mjs';
import { redactSensitiveText } from './md16-server.mjs';

export const integrationProviders = ['github', 'n8n', 'gaming', 'job_hunter'];
export const executionStates = ['queued', 'running', 'succeeded', 'failed', 'uncertain', 'cancelled'];

const wfIdSchema = z.string().trim().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const optionalPositiveId = z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional();

export const workflowMetadataSchema = z.object({
  workflow_id: wfIdSchema,
  display_name: z.string().trim().max(255).default(''),
  category: z.string().trim().min(1).max(80).default('general'),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  schedule_summary: z.string().trim().max(160).default(''),
  allow_synthetic_test: z.boolean().default(false),
  project_workspace_id: optionalPositiveId,
  crm_lead_id: z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).nullable().optional(),
  task_id: optionalPositiveId,
  gaming_job_id: z.string().trim().max(128).default(''),
  notes: z.string().trim().max(2000).default('')
}).strict();

export const manualSyntheticRunSchema = z.object({
  workflow_id: wfIdSchema,
  workflow_name: z.string().trim().min(1).max(255),
  idempotency_key: z.string().trim().min(4).max(160),
  confirm: z.boolean(),
  reason: z.string().trim().min(3).max(500)
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

export function collectorAutomationData(snapshot, now = Date.now()) {
  const n = snapshot?.n8n;
  const updated = snapshot?.source_updated_at?.n8n;
  const time = Date.parse(updated);
  const fresh = Number.isFinite(time) && time <= now + 30000 && now - time < 120000;
  const safe = value => redactSensitiveText(String(value ?? '')).slice(0, 255);
  const folders = new Map((Array.isArray(n?.folders) ? n.folders : []).filter(f => f?.id).map(f => [String(f.id), f]));
  function folderPath(id) {
    if (!id) return 'Personal';
    const names = [], seen = new Set();
    while (id && names.length < 40) {
      id = String(id);
      if (seen.has(id) || !folders.has(id)) return 'Unresolved folder / ' + names.reverse().join(' / ');
      seen.add(id);
      const f = folders.get(id);
      names.push(safe(f.name));
      id = f.parent_id;
    }
    return 'Personal / ' + names.reverse().join(' / ');
  }
  const byId = new Map();
  for (const w of Array.isArray(n?.workflows) ? n.workflows : []) {
    if (!w?.id || !/^[A-Za-z0-9_.:-]{1,128}$/.test(String(w.id))) continue;
    byId.set(String(w.id), { id: String(w.id), name: safe(w.name || w.id), active: typeof w.active === 'boolean' ? w.active : null, folder: folderPath(w.folder_id), updated_at: w.updated_at || w.updatedAt || null });
  }
  const workflows = [...byId.values()];
  const statuses = {success:'succeeded',error:'failed',crashed:'failed',running:'running',waiting:'waiting',new:'queued',canceled:'cancelled',cancelled:'cancelled',unknown:'unknown'};
  const history = new Map();
  for (const e of Array.isArray(n?.executions) ? n.executions : []) {
    if (!e?.id || !/^[0-9]{1,20}$/.test(String(e.id)) || !byId.has(String(e.workflow_id))) continue;
    const started = Date.parse(e.started_at), stopped = Date.parse(e.stopped_at);
    history.set(String(e.id), {id:String(e.id), workflow_id:String(e.workflow_id), workflow_name:byId.get(String(e.workflow_id)).name, status:Object.hasOwn(statuses,e.status)?statuses[e.status]:'unknown', started_at:Number.isFinite(started)?new Date(started).toISOString():null, stopped_at:Number.isFinite(stopped)?new Date(stopped).toISOString():null, duration_ms:Number.isFinite(started)&&Number.isFinite(stopped)&&stopped>=started?stopped-started:null});
  }
  const counts = {};
  for (const key of ['total','success','errors','running']) counts[key] = Number.isSafeInteger(n?.today?.[key]) && n.today[key]>=0 ? n.today[key] : null;
  return {workflows, executions:[...history.values()], fresh, updated_at:updated || null, today:counts, active:workflows.filter(w=>w.active===true).length, inactive:workflows.filter(w=>w.active===false).length, unknown:workflows.filter(w=>w.active===null).length};
}

export async function getAutomationCenterData(owner, url, { run = query, readSnapshot = storedSnapshot } = {}) {
  const pg = isPg();
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 160);
  const workflowId = (sp.get('workflow_id') || '').trim();
  const integration = (sp.get('integration') || '').trim();
  const status = (sp.get('status') || '').trim();
  const dateFrom = (sp.get('date_from') || '').trim();
  const dateTo = (sp.get('date_to') || '').trim();
  const page = Math.max(1, Math.min(200, Number(sp.get('page')) || 1));
  const limit = Math.max(1, Math.min(50, Number(sp.get('limit')) || 15));
  const offset = (page - 1) * limit;

  const wb = whereBuilder(pg);
  wb.addRaw('1=1', 'TRUE');
  if (workflowId && workflowId !== 'all') {
    wb.add('workflow_id = ?', p => `workflow_id = ${p}`, wfIdSchema.parse(workflowId));
  }
  if (integration && integration !== 'all') {
    if (!integrationProviders.includes(integration)) throw new HttpError(400, 'Invalid integration filter.');
    wb.add('integration = ?', p => `integration = ${p}`, integration);
  }
  if (status && status !== 'all') {
    if (!executionStates.includes(status)) throw new HttpError(400, 'Invalid status filter.');
    wb.add('status = ?', p => `status = ${p}`, status);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    wb.add('DATE(started_at) >= ?', p => `(started_at AT TIME ZONE 'UTC')::date >= ${p}::date`, dateFrom);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    wb.add('DATE(started_at) <= ?', p => `(started_at AT TIME ZONE 'UTC')::date <= ${p}::date`, dateTo);
  }
  if (search) {
    const pat = `%${search}%`;
    wb.add(
      '(workflow_name LIKE ? OR workflow_id LIKE ? OR correlation_id LIKE ?)',
      (p1, p2, p3) => `(workflow_name ILIKE ${p1} OR workflow_id ILIKE ${p2} OR correlation_id ILIKE ${p3})`,
      pat, pat, pat
    );
  }

  let snap = null;
  try { snap = await readSnapshot(); } catch { snap = null; }
  const collected = collectorAutomationData(snap);
  const n8nWorkflowsRaw = collected.workflows;

  const [summaryRow, countRow, historyRows, healthRows, metaRows, providerRows, auditRows, workspaces, leads, tasks] = await Promise.all([
    run(dialectSql(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(status = 'succeeded'), 0) AS succeeded,
        COALESCE(SUM(status = 'failed'), 0) AS failed,
        COALESCE(SUM(status = 'running'), 0) AS running,
        COALESCE(SUM(status = 'queued'), 0) AS queued,
        COALESCE(SUM(status = 'uncertain'), 0) AS uncertain,
        COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
        AVG(CASE WHEN status IN ('succeeded','failed') THEN duration_ms END) AS avg_duration_ms
      FROM next_automation_executions
    `, `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status = 'succeeded') AS succeeded,
        COUNT(*) FILTER (WHERE status = 'failed') AS failed,
        COUNT(*) FILTER (WHERE status = 'running') AS running,
        COUNT(*) FILTER (WHERE status = 'queued') AS queued,
        COUNT(*) FILTER (WHERE status = 'uncertain') AS uncertain,
        COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
        AVG(CASE WHEN status IN ('succeeded','failed') THEN duration_ms END) AS avg_duration_ms
      FROM next_automation_executions
    `)).then(r => r[0] || {}),
    run(`SELECT COUNT(*) AS count FROM next_automation_executions ${wb.where()}`, wb.values).then(r => r[0] || { count: 0 }),
    run(`SELECT * FROM next_automation_executions ${wb.where()} ORDER BY started_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, wb.values),
    workflowHealth(run).catch(() => []),
    run(dialectSql('SELECT * FROM next_automation_metadata WHERE owner_id=? ORDER BY updated_at DESC', 'SELECT * FROM next_automation_metadata WHERE owner_id=$1 ORDER BY updated_at DESC'), [owner]).catch(() => []),
    run(dialectSql(
      "SELECT integration, COUNT(*) AS count, COALESCE(SUM(status='failed'), 0) AS failures, AVG(duration_ms) AS avg_ms FROM next_automation_executions GROUP BY integration",
      "SELECT integration, COUNT(*) AS count, COUNT(*) FILTER (WHERE status='failed') AS failures, AVG(duration_ms) AS avg_ms FROM next_automation_executions GROUP BY integration"
    ), []).catch(() => []),
    run(dialectSql('SELECT * FROM next_automation_audit WHERE owner_id=? ORDER BY id DESC LIMIT 30', 'SELECT * FROM next_automation_audit WHERE owner_id=$1 ORDER BY id DESC LIMIT 30'), [owner]).catch(() => []),
    run(dialectSql('SELECT id, title FROM next_project_workspaces WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title FROM next_project_workspaces WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => []),
    run('SELECT id, title FROM next_crm_leads ORDER BY updated_at DESC LIMIT 40', []).catch(() => []),
    run(dialectSql('SELECT id, title FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', 'SELECT id, title FROM next_workspace_tasks WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 40'), [owner]).catch(() => [])
  ]);

  const totalExecs = Number(summaryRow.total || 0);
  const decided = Number(summaryRow.succeeded || 0) + Number(summaryRow.failed || 0);
  const metaMap = new Map(metaRows.map(m => [m.workflow_id, m]));

  // Redact any sensitive URLs/secrets from snapshot n8n workflows and combine cleanly without modifying n8n
  const collectorInventory = n8nWorkflowsRaw.map(wf => {
    const id = String(wf.id || wf.name || 'unknown').slice(0, 128);
    const meta = metaMap.get(id);
    return {
      id,
      name: redactSensitiveText(wf.name || id).slice(0, 200),
      active: wf.active,
      folder: wf.folder,
      updated_at: wf.updatedAt || wf.updated_at || null,
      schedule_summary: meta?.schedule_summary || (wf.trigger === 'schedule' ? 'Scheduled in n8n (read-only)' : ''),
      category: meta?.category || 'n8n_collector',
      tags: meta ? parseJson(meta.tags, []) : [],
      allow_synthetic_test: Boolean(meta?.allow_synthetic_test),
      source: 'n8n_collector_snapshot'
    };
  });

  // Include dashboard-tracked synthetic or registered workflows not in n8n collector snapshot
  const seenIds = new Set(collectorInventory.map(w => w.id));
  for (const m of metaRows) {
    if (!seenIds.has(m.workflow_id)) {
      collectorInventory.push({
        id: m.workflow_id,
        name: m.display_name || m.workflow_id,
        active: null,
        folder: 'Dashboard Registered',
        updated_at: m.updated_at,
        schedule_summary: m.schedule_summary,
        category: m.category,
        tags: parseJson(m.tags, []),
        allow_synthetic_test: Boolean(m.allow_synthetic_test),
        source: 'dashboard_metadata'
      });
    }
  }

  return {
    scope_notice: 'Tracked dashboard executions (next_automation_executions) are distinct from n8n collector workflows. Production n8n dispatch remains disabled.',
    production_dispatch_enabled: false,
    tracked_overview: {
      total: totalExecs,
      succeeded: Number(summaryRow.succeeded || 0),
      failed: Number(summaryRow.failed || 0),
      running: Number(summaryRow.running || 0),
      queued: Number(summaryRow.queued || 0),
      uncertain: Number(summaryRow.uncertain || 0),
      cancelled: Number(summaryRow.cancelled || 0),
      success_rate_percent: decided ? Math.round((Number(summaryRow.succeeded || 0) / decided) * 1000) / 10 : null,
      avg_duration_ms: summaryRow.avg_duration_ms !== null && summaryRow.avg_duration_ms !== undefined ? Math.round(Number(summaryRow.avg_duration_ms)) : null
    },
    n8n_collector: {
      connected: Boolean(snap?.n8n),
      total_snapshot_workflows: n8nWorkflowsRaw.length,
      updated_at: collected.updated_at,
      fresh: collected.fresh,
      active: collected.active,
      inactive: collected.inactive,
      unknown: collected.unknown,
      today: collected.today,
      recent_executions: collected.executions,
      history_scope: 'Latest collector executions only; daily counts use Asia/Kolkata.'
    },
    workflows: collectorInventory,
    workflow_health: healthRows.map(h => ({
      workflow_id: h.workflow_id,
      workflow_name: h.workflow_name,
      integration: h.integration,
      last_success: h.last_success,
      last_failure: h.last_failure,
      recent_failures: Number(h.recent_failures || 0),
      stale_jobs: Number(h.stale_jobs || 0)
    })),
    metadata: metaRows.map(m => ({
      ...m,
      id: String(m.id),
      tags: parseJson(m.tags, []),
      allow_synthetic_test: Boolean(m.allow_synthetic_test),
      project_workspace_id: m.project_workspace_id ? String(m.project_workspace_id) : null,
      task_id: m.task_id ? String(m.task_id) : null
    })),
    history: {
      data: historyRows.map(r => ({
        id: String(r.id),
        workflow_id: r.workflow_id,
        workflow_name: redactSensitiveText(r.workflow_name),
        integration: r.integration,
        operation: r.operation,
        status: r.status,
        error_code: r.error_code || null,
        duration_ms: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
        retry_count: Number(r.retry_count || 0),
        correlation_id: r.correlation_id,
        started_at: r.started_at,
        completed_at: r.completed_at,
        stale: ['running', 'queued'].includes(r.status) && Date.now() - parseUtcMs(r.heartbeat_at) > 300000,
        retry: retryDecision(r)
      })),
      total: Number(countRow.count || 0),
      page,
      limit
    },
    analytics: {
      provider_distribution: providerRows.map(p => ({
        integration: p.integration,
        count: Number(p.count),
        failures: Number(p.failures || 0),
        avg_duration_ms: p.avg_ms !== null && p.avg_ms !== undefined ? Math.round(Number(p.avg_ms)) : null
      }))
    },
    audit: auditRows.map(a => ({ ...a, id: String(a.id) })),
    available_targets: {
      project_workspaces: workspaces.map(w => ({ id: String(w.id), title: w.title })),
      crm_leads: leads.map(l => ({ id: String(l.id), title: l.title })),
      tasks: tasks.map(t => ({ id: String(t.id), title: t.title }))
    }
  };
}

export async function getExecutionDetail(id, run = query) {
  if (!/^[1-9][0-9]{0,19}$/.test(String(id))) throw new HttpError(404, 'Execution record not found.');
  const rows = await run(dialectSql('SELECT * FROM next_automation_executions WHERE id=?', 'SELECT * FROM next_automation_executions WHERE id=$1'), [id]);
  if (!rows.length) throw new HttpError(404, 'Execution record not found.');
  const row = rows[0];
  return {
    execution: {
      id: String(row.id),
      workflow_id: row.workflow_id,
      workflow_name: redactSensitiveText(row.workflow_name),
      integration: row.integration,
      operation: row.operation,
      execution_id: row.execution_id ? redactSensitiveText(row.execution_id) : null,
      correlation_id: row.correlation_id,
      status: row.status,
      error_code: row.error_code || null,
      duration_ms: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
      retry_count: Number(row.retry_count || 0),
      started_at: row.started_at,
      completed_at: row.completed_at,
      retry: retryDecision(row),
      redacted: true
    }
  };
}

export async function saveWorkflowMetadata(owner, rawInput, run = query) {
  const pg = isPg();
  const input = workflowMetadataSchema.parse(rawInput);
  if (input.project_workspace_id) {
    const r = await run(dialectSql('SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?', 'SELECT id FROM next_project_workspaces WHERE id=$1 AND owner_id=$2'), [String(input.project_workspace_id), owner]);
    if (!r.length) throw new HttpError(404, 'Referenced project workspace not found.');
  }
  if (input.crm_lead_id) {
    const r = await run(dialectSql('SELECT id FROM next_crm_leads WHERE id=?', 'SELECT id FROM next_crm_leads WHERE id=$1'), [input.crm_lead_id]);
    if (!r.length) throw new HttpError(404, 'Referenced CRM lead not found.');
  }
  if (input.task_id) {
    const r = await run(dialectSql('SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?', 'SELECT id FROM next_workspace_tasks WHERE id=$1 AND owner_id=$2'), [String(input.task_id), owner]);
    if (!r.length) throw new HttpError(404, 'Referenced task not found.');
  }

  await run(dialectSql(`
    INSERT INTO next_automation_metadata (
      owner_id, workflow_id, display_name, category, tags, schedule_summary, allow_synthetic_test,
      project_workspace_id, crm_lead_id, task_id, gaming_job_id, notes, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE
      display_name = VALUES(display_name),
      category = VALUES(category),
      tags = VALUES(tags),
      schedule_summary = VALUES(schedule_summary),
      allow_synthetic_test = VALUES(allow_synthetic_test),
      project_workspace_id = VALUES(project_workspace_id),
      crm_lead_id = VALUES(crm_lead_id),
      task_id = VALUES(task_id),
      gaming_job_id = VALUES(gaming_job_id),
      notes = VALUES(notes),
      version = version + 1,
      updated_at = UTC_TIMESTAMP()
  `, `
    INSERT INTO next_automation_metadata (
      owner_id, workflow_id, display_name, category, tags, schedule_summary, allow_synthetic_test,
      project_workspace_id, crm_lead_id, task_id, gaming_job_id, notes, version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (owner_id, workflow_id) DO UPDATE SET
      display_name = EXCLUDED.display_name,
      category = EXCLUDED.category,
      tags = EXCLUDED.tags,
      schedule_summary = EXCLUDED.schedule_summary,
      allow_synthetic_test = EXCLUDED.allow_synthetic_test,
      project_workspace_id = EXCLUDED.project_workspace_id,
      crm_lead_id = EXCLUDED.crm_lead_id,
      task_id = EXCLUDED.task_id,
      gaming_job_id = EXCLUDED.gaming_job_id,
      notes = EXCLUDED.notes,
      version = next_automation_metadata.version + 1,
      updated_at = CURRENT_TIMESTAMP
  `), [
    owner, input.workflow_id, input.display_name, input.category, JSON.stringify(input.tags),
    input.schedule_summary, pg ? Boolean(input.allow_synthetic_test) : (input.allow_synthetic_test ? 1 : 0),
    input.project_workspace_id ? String(input.project_workspace_id) : null,
    input.crm_lead_id ?? null,
    input.task_id ? String(input.task_id) : null,
    input.gaming_job_id, input.notes
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_automation_metadata WHERE owner_id=? AND workflow_id=?', 'SELECT * FROM next_automation_metadata WHERE owner_id=$1 AND workflow_id=$2'), [owner, input.workflow_id]);
  return { metadata: { ...row, id: String(row.id), tags: parseJson(row.tags, []) } };
}

export async function triggerSafeRetry(owner, execId, { run = query, retryTx = transaction } = {}) {
  const res = await retryExecution(execId, retryTx);
  await run(dialectSql(`
    INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
    VALUES (?, ?, 'retry_queued', ?, ?, 'queued', 'Manual review retry queued cleanly without external dispatch.', UTC_TIMESTAMP())
  `, `
    INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
    VALUES ($1, $2, 'retry_queued', $3, $4, 'queued', 'Manual review retry queued cleanly without external dispatch.', CURRENT_TIMESTAMP)
  `), [owner, String(execId), `retry:${execId}`, randomUUID()]).catch(() => {});
  return res;
}

export async function triggerSyntheticManualRun(owner, rawInput, run = query) {
  const input = manualSyntheticRunSchema.parse(rawInput);
  if (!input.confirm) throw new HttpError(400, 'Explicit confirmation is required.');
  const corr = randomUUID();

  // Enforce strict production protection: allow ONLY synthetic workflows explicitly opted in
  const metaRows = await run(dialectSql('SELECT allow_synthetic_test FROM next_automation_metadata WHERE owner_id=? AND workflow_id=?', 'SELECT allow_synthetic_test FROM next_automation_metadata WHERE owner_id=$1 AND workflow_id=$2'), [owner, input.workflow_id]);
  const isSyntheticId = input.workflow_id.startsWith('synth-') || metaRows[0]?.allow_synthetic_test === true || Number(metaRows[0]?.allow_synthetic_test) === 1;
  if (!isSyntheticId) {
    await run(dialectSql(`
      INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
      VALUES (?, ?, 'blocked_production_dispatch', ?, ?, 'blocked', 'Production workflow execution disabled.', UTC_TIMESTAMP())
    `, `
      INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
      VALUES ($1, $2, 'blocked_production_dispatch', $3, $4, 'blocked', 'Production workflow execution disabled.', CURRENT_TIMESTAMP)
    `), [owner, input.workflow_id, input.idempotency_key, corr]);
    throw new HttpError(403, 'Production workflow dispatch is disabled. Only allowlisted synthetic test workflows may execute.');
  }

  const exec = await beginExecution({
    workflow_id: input.workflow_id,
    workflow_name: input.workflow_name,
    integration: 'n8n',
    operation: 'inspect',
    idempotency_key: input.idempotency_key,
    correlation_id: corr
  }, run);

  if (!exec.duplicate && exec.status === 'queued') {
    await recordExecution({
      id: String(exec.id),
      version: Number(exec.version || 1),
      status: 'succeeded',
      execution_id: `synth-${exec.id}`
    }, run);
  }

  await run(dialectSql(`
    INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
    VALUES (?, ?, 'manual_synthetic_run', ?, ?, ?, ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_automation_audit (owner_id, workflow_id, action_type, idempotency_key, correlation_id, status, reason, created_at)
    VALUES ($1, $2, 'manual_synthetic_run', $3, $4, $5, $6, CURRENT_TIMESTAMP)
  `), [owner, input.workflow_id, input.idempotency_key, corr, exec.duplicate ? 'duplicate_skipped' : 'succeeded', input.reason]);

  return { ok: true, duplicate: Boolean(exec.duplicate), execution_id: String(exec.id), synthetic_only: true };
}

export async function syncAutomationAlerts(owner, run = query) {
  const pg = isPg();
  const health = await workflowHealth(run);
  const failing = health.filter(w => Number(w.recent_failures || 0) > 0 || Number(w.stale_jobs || 0) > 0);
  let queued = 0;
  for (const wf of failing.slice(0, 15)) {
    const hash = createHash('sha256').update(`auto-alert:${wf.workflow_id}:${new Date().toISOString().slice(0, 13)}`).digest('hex');
    const corr = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    const res = await run(dialectSql(
      "INSERT IGNORE INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('AUTOMATION_ALERT', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
      "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('AUTOMATION_ALERT', $1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id"
    ), [corr]);
    if (affectedCount(res, pg) > 0) queued++;
  }
  return { checked_workflows: health.length, failing_or_stale: failing.length, notifications_recorded: queued };
}
