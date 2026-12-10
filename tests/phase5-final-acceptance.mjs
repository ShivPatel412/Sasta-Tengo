import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

const writeBase = process.env.P9_WRITE_URL || 'http://p9-write:3000';
const readBase = process.env.P9_READ_URL || 'http://p9-review:3000';
const sessionCookie = process.env.P9_SESSION_COOKIE;
const origin = process.env.P9_ORIGIN || 'https://localhost:3443';
const dbHost = process.env.P9_DB_HOST || 'p9-mysql';
const dbName = process.env.P9_DB_NAME || 'p9_test';
const dbPassword = process.env.P9_DB_PASSWORD;

assert.ok(sessionCookie, 'Session cookie required');
assert.ok(dbPassword && !dbHost.includes('master'), 'Isolated DB required');

let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const started = performance.now();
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
  const ms = Math.round(performance.now() - started);
  const text = await res.text();
  assert.equal(res.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`);
  checks++;
  return {
    status: res.status,
    ms,
    headers: res.headers,
    text,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth, origin & read-only gates on MD-16 and MD-17
for (const ep of ['admin/server/overview', 'admin/server/logs', 'admin/automation-center', 'admin/automation-center/executions/1']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/server/operations', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: {} });
await req('admin/automation-center/manual-run', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: {} });
await req('admin/server/backups', 503, { mode: 'review', method: 'POST', data: { backup_name: 'x', target_scope: 'y' } });
await req('admin/automation-center/manual-run', 503, { mode: 'review', method: 'POST', data: {} });

// 2. Seed synthetic collector snapshot (with secrets to test redaction!) & failing automation execution
const pool = mysql.createPool({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: dbName, dateStrings: true });
const freshIso = new Date().toISOString();
const collectorPayload = {
  updated_at: freshIso,
  source_updated_at: { n8n: freshIso },
  n8n: {
    scope: { project_id: 'UWCIZeLCvuUGM9uC', folder_id: null },
    workflows: [
      { id: 'n8n-prod-1', name: 'Job Collector', active: true, folder: 'Automation', trigger: 'schedule' },
      { id: 'n8n-prod-2', name: 'GitHub Portfolio Sync', active: false, folder: 'Portfolio' }
    ]
  },
  storage: {
    C: { used_gb: 210, total_gb: 500, free_gb: 290 },
    D: { used_gb: 450, total_gb: 1000, free_gb: 550 },
    WSL: { used_gb: 38, total_gb: 256, free_gb: 218 }
  },
  services: {
    host: { wsl_cpu_percent: 18, windows_cpu_percent: 24, wsl_ram_used_mib: 6144, wsl_ram_total_mib: 32768, windows_ram_used_mib: 22400, windows_ram_total_mib: 65536 },
    tunnel: { status: 'connected' },
    postgres: { status: 'available' },
    containers: [
      { name: 'shiv-master-mysql', image: 'mysql:8.4', status: 'Up 4 days', health: 'healthy', env: ['MYSQL_ROOT_PASSWORD=supersecret'] },
      { name: 'n8n', image: 'n8nio/n8n', status: 'Up 4 days', health: 'healthy' }
    ],
    catalog: [
      { name: 'SHIV OS Studio', status: 'healthy', latency_ms: 4 },
      { name: 'shivpatel.in', status: 'healthy', latency_ms: 9 },
      { name: 'Gaming V7', status: 'healthy', latency_ms: 12 },
      { name: 'ServerOS', status: 'healthy', latency_ms: 5 },
      { name: 'Traefik', status: 'healthy', latency_ms: 3 },
      { name: 'Homarr', status: 'healthy', latency_ms: 7 }
    ]
  },
  errors: [{ at: freshIso, message: 'Sample warning with Bearer super_secret_token_999 and password=db_pw_123' }],
  automations: {
    gaming_v71: {
      health: { gpu_percent: 14, gpu_used_mib: 1850, gpu_total_mib: 10240, gpu_temp_c: 49, gpu_power_w: 72 }
    }
  }
};
await pool.execute('INSERT INTO next_control_snapshot (id, collected_ms, payload) VALUES (1, ?, ?)', [Date.now(), JSON.stringify(collectorPayload)]);

const [execIns] = await pool.execute(
  "INSERT INTO next_automation_executions (workflow_id, workflow_name, integration, operation, idempotency_key, correlation_id, status, error_code, duration_ms, started_at, completed_at, heartbeat_at) VALUES ('n8n-prod-1', 'Job Collector Run', 'n8n', 'inspect', 'seed-hash-1', '11111111-1111-4111-a111-111111111111', 'failed', 'TIMEOUT', 1420, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))"
);
const failedExecId = String(execIns.insertId);
checks += 2;

// 3. MD-16 Server Control API verification
const srvOv = (await req('admin/server/overview', 200)).body;
assert.equal(srvOv.collector.fresh, true);
assert.equal(srvOv.cpu.wsl_percent, 18);
assert.equal(srvOv.cpu.windows_host_percent, 24);
assert.equal(srvOv.gpu.used_mib, 1850);
assert.equal(srvOv.gpu.temp_c, 49);
assert.equal(srvOv.storage_volumes.length, 3);
assert.equal(srvOv.services.length, 12);
assert.equal(srvOv.services.find(s => s.name === 'WordPress').status, 'unknown');
assert.equal(srvOv.controls.unrestricted_shell_disabled, true);
assert.equal(srvOv.controls.docker_socket_mounted, false);
assert.equal('env' in srvOv.docker_containers[0], false);

const logs = (await req('admin/server/logs', 200)).body;
assert.equal(logs.redacted, true);
const logsText = JSON.stringify(logs);
assert.equal(logsText.includes('super_secret_token_999'), false, 'Bearer token must be redacted');
assert.equal(logsText.includes('db_pw_123'), false, 'Password must be redacted');

await req('admin/server/capture', 200, { method: 'POST', data: {} });
const backupRes = (await req('admin/server/backups', 201, {
  method: 'POST',
  data: { backup_name: 'nightly-2026-12-09.sql.zst', target_scope: 'shiv-master-mysql', storage_location: 'D:/backups', byte_size: 409600 }
})).body;
assert.equal(backupRes.backup.restoration_verified, false);
assert.match(backupRes.backup.verification_note, /unverified/i);

await req('admin/server/operations', 403, { method: 'POST', data: { service_name: 'ArbitraryProc', operation_type: 'inspect_status', confirmed: true, reason: 'Bad target' } });
await req('admin/server/operations', 403, { method: 'POST', data: { service_name: 'MySQL', operation_type: 'restart', confirmed: true, reason: 'Verify disabled' } });
const opOk = (await req('admin/server/operations', 201, { method: 'POST', data: { service_name: 'MySQL', operation_type: 'inspect_status', confirmed: true, reason: 'Latency verification' } })).body;
assert.equal(opOk.status, 'recorded');

// 4. MD-17 Automation Center API verification
const autoData = (await req('admin/automation-center', 200)).body;
assert.equal(autoData.production_dispatch_enabled, false);
assert.equal(autoData.n8n_collector.total_snapshot_workflows, 2);
assert.equal(autoData.tracked_overview.failed, 1);

const execDetail = (await req(`admin/automation-center/executions/${failedExecId}`, 200)).body;
assert.equal(execDetail.execution.retry.eligible, true);
const retryRes = (await req(`admin/automation-center/executions/${failedExecId}/retry`, 200, { method: 'POST', data: {} })).body;
assert.equal(retryRes.status, 'queued');
assert.equal(retryRes.execution_started, false);

// Production workflow trigger blocked (403); synthetic workflow trigger succeeds & deduplicates cleanly
await req('admin/automation-center/manual-run', 403, {
  method: 'POST',
  data: { workflow_id: 'n8n-prod-1', workflow_name: 'Job Collector', idempotency_key: 'prod-attempt-1', confirm: true, reason: 'Blocked prod test' }
});
const synth1 = (await req('admin/automation-center/manual-run', 201, {
  method: 'POST',
  data: { workflow_id: 'synth-smoke-test', workflow_name: 'Synthetic Smoke Test', idempotency_key: 'synth-idem-001', confirm: true, reason: 'Phase 5 acceptance' }
})).body;
assert.equal(synth1.synthetic_only, true);
assert.equal(synth1.duplicate, false);
const synth2 = (await req('admin/automation-center/manual-run', 201, {
  method: 'POST',
  data: { workflow_id: 'synth-smoke-test', workflow_name: 'Synthetic Smoke Test', idempotency_key: 'synth-idem-001', confirm: true, reason: 'Phase 5 acceptance' }
})).body;
assert.equal(synth2.duplicate, true);

await req('admin/automation-center/metadata', 200, {
  method: 'POST',
  data: { workflow_id: 'n8n-prod-1', display_name: 'Job Collector (Read-Only)', category: 'job_automation', tags: ['daily', 'readonly'], schedule_summary: 'Every 6h in n8n' }
});
await req('admin/automation-center/alerts-sync', 200, { method: 'POST', data: {} });

// 5. Database Upgrade Compatibility Verification (create legacy schema 000..021 + seed legacy data -> apply 022..040 sequentially!)
const upgradeSchema='p9_upgrade_'+randomUUID().replaceAll('-','');
await pool.query('CREATE DATABASE ??',[upgradeSchema]);
const upgConn = await mysql.createConnection({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: upgradeSchema, dateStrings: true });
const legacyFiles = [
  '000-fresh-portfolio.sql', '001-next-support.sql', '002-dashboard-appearance.sql',
  '003-project-automation.sql', '004-control-snapshot.sql', '006-workspace-management.sql', '007-lead-conversations.sql',
  '010-v7-intake.sql', '011-v7-framing.sql', '012-shiv-whatsapp-leads.sql', '014-rsvps.sql', '016-phase4-automation.sql', '017-phase4-notifications.sql', '019-phase4-monitoring.sql', '020-master-notification-reads.sql', '021-master-project-order-index.sql'
];
for (const f of legacyFiles) {
  const sql = await readFile(new URL(`../scripts/${f}`, import.meta.url), 'utf8');
  for (const st of sql.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) await upgConn.query(st);
}
await upgConn.execute("INSERT INTO projects (title, description, poster, gallery, technologies, category, created_at, updated_at) VALUES ('Legacy Project', 'Preserved across upgrades', 'https://cdn.shivpatel.in/legacy.webp', '[]', '[]', 'web', UTC_TIMESTAMP(), UTC_TIMESTAMP())");
await upgConn.execute("INSERT INTO contacts (name, email, subject, message, created_at, updated_at) VALUES ('Legacy Contact', 'legacy@example.com', 'Hi', 'Old message', UTC_TIMESTAMP(), UTC_TIMESTAMP())");

const additiveFiles = [
  '022-crm-manual-contacts.sql', '023-crm-sales-leads.sql', '024-crm-appointments.sql',
  '025-crm-notes.sql', '026-crm-automation.sql', '027-md03-tasks.sql', '028-md04-projects.sql',
  '029-md05-experience.sql', '030-md06-gaming-studio.sql', '031-md08-job-hunter.sql',
  '032-md09-master-settings.sql', '033-md10-idea-vault.sql', '034-md11-knowledge-base.sql',
  '035-md12-ai-model-lab.sql', '036-md15-prompt-library.sql', '037-md13-business-hub.sql',
  '038-md14-personal-roadmap.sql', '039-md16-server-control.sql', '040-md17-automation-center.sql'
];
for (const f of additiveFiles) {
  const sql = await readFile(new URL(`../scripts/${f}`, import.meta.url), 'utf8');
  for (const st of sql.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) await upgConn.query(st);
}
const [legProj] = await upgConn.execute('SELECT title FROM projects');
const [legContact] = await upgConn.execute('SELECT name FROM contacts');
const [upgTables] = await upgConn.execute('SHOW TABLES');
assert.equal(legProj[0].title, 'Legacy Project');
assert.equal(legContact[0].name, 'Legacy Contact');
const [freshTables] = await pool.query('SHOW TABLES');
const tableNames = rows => rows.map(row => Object.values(row)[0]).sort();
assert.deepEqual(tableNames(upgTables),tableNames(freshTables));
await upgConn.end();
await pool.end();
checks += 3;

// 6. Cross-Module Health & Latency Benchmark across ALL 17 modules
const latencyEndpoints = [
  'admin/stats',
  'admin/master-kpis',
  'admin/master-search?q=Legacy',
  'admin/master-notifications',
  'admin/master-settings',
  'admin/tasks-v2',
  'admin/project-workspace',
  'admin/experience-workspace',
  'admin/gaming-v7-dashboard',
  'admin/jobs-v2',
  'admin/ideas/overview',
  'admin/knowledge/overview',
  'admin/models/overview',
  'admin/prompts/overview',
  'admin/business/overview',
  'admin/roadmap/overview',
  'admin/server/overview',
  'admin/automation-center'
];
const timings = [];
for (const ep of latencyEndpoints) {
  const r = await req(ep, 200);
  timings.push({ endpoint: ep, ms: r.ms });
}

console.log(JSON.stringify({
  status: 'PASS',
  checks,
  upgradeTables: upgTables.length,
  servicesReported: srvOv.services.length,
  timings
}));
