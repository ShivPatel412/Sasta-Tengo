import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, transaction, closePostgresDatabase } from '../lib/db.mjs';
import { saveSnapshot, storedSnapshot } from '../lib/control-feed.mjs';
import { captureHealth } from '../lib/backend-monitoring.mjs';
import { beginExecution, recordExecution, executionHistory, retryExecution, workflowHealth } from '../lib/automation-executions.mjs';
import { dispatchReviewedRetries } from '../lib/automation-retry-dispatcher.mjs';
import { executeWorkflow } from '../lib/workspace-workflows.mjs';
import { masterAutomationOverview } from '../lib/master-automation-overview.mjs';
import { masterKpis } from '../lib/master-kpis.mjs';
import { masterActivity } from '../lib/master-activity.mjs';
import { searchRecords } from '../lib/master-search.mjs';
import { dashboardStats } from '../lib/dashboard-stats.mjs';
import { getServerOverview, getRedactedLogs, captureServerSnapshotHealth, recordBackupMetadata, requestServiceOperation } from '../lib/md16-server.mjs';
import { getAutomationCenterData, getExecutionDetail, saveWorkflowMetadata, triggerSafeRetry, triggerSyntheticManualRun, syncAutomationAlerts } from '../lib/md17-automation.mjs';

const RUN_LIVE = process.env.PG06B_SERVER_AUTO === '1';

test('PG-06B.12 Server Control, Automation Center & Master Overview Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const synthWfId = `synth-wf-${suffix}`;
  const reqId = randomUUID();
  let ownerId = null;
  let prevSnapshot = null;
  let hadPrevSnapshot = false;
  let healthCorrs = [];
  let notifCorrs = [];
  let cleanupDone = false;

  try {
    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',
      [`SA Owner ${suffix}`, `sa-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    ownerId = owner.id;

    // 1. Control Feed saveSnapshot / storedSnapshot (conflict timestamp guard)
    const prevRows = await query('SELECT collected_ms, payload FROM next_control_snapshot WHERE id=1');
    if (prevRows.length) {
      hadPrevSnapshot = true;
      prevSnapshot = prevRows[0];
    }
    const nowIso = new Date().toISOString();
    const snapPayload = {
      updated_at: nowIso,
      source_updated_at: { n8n: nowIso },
      n8n: { scope: { project_id: 'UWCIZeLCvuUGM9uC', folder_id: null }, workflows: [{ id: synthWfId, name: `Workflow ${suffix}`, active: false }] },
      services: { host: { wsl_cpu_percent: 12.5, windows_cpu_percent: 18.0 }, postgres: { status: 'available' }, tunnel: { status: 'healthy' }, containers: [{ name: 'postgres_shared', status: 'running', health: 'healthy' }] },
      automations: { gaming_v71: { health: { gpu_used_mib: 1024, gpu_total_mib: 10240, gpu_percent: 10, gpu_temp_c: 45, gpu_power_w: 60 } } }
    };
    await saveSnapshot(snapPayload);
    const loadedSnap = await storedSnapshot();
    assert.equal(loadedSnap.n8n.workflows[0].id, synthWfId);

    // 2. Backend Monitoring captureHealth + MD-16 Server Control
    const hCap = await captureHealth({ env: { MEDIA_STORAGE_ROOT: '/tmp' } });
    healthCorrs.push(hCap.correlation_id);

    const backup = await recordBackupMetadata(ownerId, {
      backup_name: `bk-${suffix}`,
      target_scope: 'sasta_pg05_val',
      storage_location: '/mnt/e/ServerBackups/synthetic',
      byte_size: 4096,
      checksum_sha256: 'a'.repeat(64)
    });
    assert.equal(backup.backup.restoration_verified, false);

    // Policy blocks restart during acceptance and logs blocked_by_policy
    await assert.rejects(
      () => requestServiceOperation(ownerId, {
        service_name: 'MySQL',
        operation_type: 'restart',
        confirmed: true,
        reason: 'Test blocked restart'
      }),
      err => err?.status === 403
    );
    const opOk = await requestServiceOperation(ownerId, {
      service_name: 'PostgreSQL',
      operation_type: 'inspect_status',
      confirmed: true,
      reason: 'Read-only health inspect'
    });
    assert.equal(opOk.status, 'recorded');

    const srvOv = await getServerOverview(ownerId);
    assert.equal(srvOv.collector.fresh, true);
    assert.equal(srvOv.backups.length, 1);
    assert.equal(srvOv.service_operations.length, 2);
    assert.equal(srvOv.controls.destructive_actions_disabled, true);

    const logs = await getRedactedLogs(ownerId);
    assert.equal(logs.redacted, true);

    const capSrv = await captureServerSnapshotHealth();
    healthCorrs.push(capSrv.correlation_id);
    for (const code of capSrv.alerts.slice(0, 5)) {
      const ch = createHash('sha256').update(`server:${code}:${new Date().toISOString().slice(0, 13)}`).digest('hex');
      notifCorrs.push(`${ch.slice(0, 8)}-${ch.slice(8, 12)}-4${ch.slice(13, 16)}-a${ch.slice(17, 20)}-${ch.slice(20, 32)}`);
    }

    // 3. Automation Executions Lifecycle, Retry Eligibility, Dispatcher & MD-17
    const ex1 = await beginExecution({
      workflow_id: synthWfId,
      workflow_name: `Synth ${suffix}`,
      integration: 'github',
      operation: 'discover',
      idempotency_key: `idem-1-${suffix}`
    });
    assert.equal(ex1.duplicate, false);

    const ex1Dup = await beginExecution({
      workflow_id: synthWfId,
      workflow_name: `Synth ${suffix}`,
      integration: 'github',
      operation: 'discover',
      idempotency_key: `idem-1-${suffix}`
    });
    assert.equal(ex1Dup.duplicate, true);

    await recordExecution({ id: String(ex1.id), version: 1, status: 'running', execution_id: `exec-${suffix}` });
    await recordExecution({ id: String(ex1.id), version: 2, status: 'failed', error_code: 'TIMEOUT' });
    await assert.rejects(
      () => recordExecution({ id: String(ex1.id), version: 2, status: 'succeeded' }),
      err => err?.status === 409
    );

    const retried = await retryExecution(String(ex1.id), transaction);
    assert.equal(retried.status, 'queued');
    assert.equal(retried.execution_started, false);

    // Make available immediately so dispatcher can claim atomically via subquery
    await query('UPDATE next_automation_executions SET available_at = CURRENT_TIMESTAMP(3) - INTERVAL \'1 second\' WHERE id = $1', [ex1.id]);
    const dispatchRes = await dispatchReviewedRetries({
      env: { ...process.env, AUTOMATION_RETRY_DISPATCH_ENABLED: '1', MIGRATION_READ_ONLY: '0' },
      handlers: new Map([[`${synthWfId}:github:discover`, async () => ({ verified: true, status: 'succeeded' })]])
    });
    assert.equal(dispatchRes.claimed, 1);
    assert.equal(dispatchRes.completed, 1);

    // Also create a recent failed execution for alert sync & manual retry audit test
    const ex2 = await beginExecution({
      workflow_id: synthWfId,
      workflow_name: `Synth Fail ${suffix}`,
      integration: 'job_hunter',
      operation: 'score',
      idempotency_key: `idem-2-${suffix}`
    });
    await recordExecution({ id: String(ex2.id), version: 1, status: 'failed', error_code: 'RATE_LIMIT' });
    await triggerSafeRetry(ownerId, String(ex2.id));

    const wfMeta = await saveWorkflowMetadata(ownerId, {
      workflow_id: synthWfId,
      display_name: `Display ${suffix}`,
      category: 'engineering',
      tags: ['pg', 'synth'],
      allow_synthetic_test: true
    });
    assert.equal(wfMeta.metadata.version, 1);
    const wfMeta2 = await saveWorkflowMetadata(ownerId, {
      workflow_id: synthWfId,
      display_name: `Display v2 ${suffix}`,
      category: 'engineering',
      tags: ['pg', 'synth', 'v2'],
      allow_synthetic_test: true
    });
    assert.equal(wfMeta2.metadata.version, 2);

    // Production workflow blocked cleanly; synth workflow allowed
    await assert.rejects(
      () => triggerSyntheticManualRun(ownerId, {
        workflow_id: 'prod-forbidden',
        workflow_name: 'Forbidden',
        idempotency_key: `k-prod-${suffix}`,
        confirm: true,
        reason: 'Attempt blocked production run'
      }),
      err => err?.status === 403
    );
    const synthRun = await triggerSyntheticManualRun(ownerId, {
      workflow_id: synthWfId,
      workflow_name: `Display v2 ${suffix}`,
      idempotency_key: `k-synth-${suffix}`,
      confirm: true,
      reason: 'Synthetic PG-06B.12 acceptance run'
    });
    assert.equal(synthRun.synthetic_only, true);
    assert.equal(synthRun.duplicate, false);

    // Put ex2 back to failed briefly to exercise syncAutomationAlerts
    await query('UPDATE next_automation_executions SET status=\'failed\', error_code=\'TIMEOUT\' WHERE id=$1', [ex2.id]);
    const alertRes = await syncAutomationAlerts(ownerId);
    assert.ok(alertRes.failing_or_stale >= 1);
    const ah = createHash('sha256').update(`auto-alert:${synthWfId}:${new Date().toISOString().slice(0, 13)}`).digest('hex');
    notifCorrs.push(`${ah.slice(0, 8)}-${ah.slice(8, 12)}-4${ah.slice(13, 16)}-a${ah.slice(17, 20)}-${ah.slice(20, 32)}`);

    const autoData = await getAutomationCenterData(
      ownerId,
      new URL(`https://local.test/api/admin/automation-center?workflow_id=${synthWfId}&search=${suffix}`)
    );
    assert.ok(autoData.history.total >= 2);
    assert.equal(autoData.production_dispatch_enabled, false);
    const exDet = await getExecutionDetail(String(ex1.id));
    assert.equal(exDet.execution.status, 'succeeded');

    // 4. Workspace workflow dispatch (with mocked fetch)
    const wfExec = await executeWorkflow(ownerId, 'mock-wf', { requestId: reqId }, {
      env: {
        ...process.env,
        AUTOMATION_TRACKING_ENABLED: '1',
        WORKSPACE_N8N_WORKFLOWS: JSON.stringify([{ id: 'mock-wf', name: 'Mock WF', url: 'https://n8n.shivpatel.in/webhook/mock-test', key: 'k'.repeat(32) }])
      },
      send: async () => new Response('ok', { status: 200 })
    });
    assert.equal(wfExec.state, 'accepted');
    const wfDup = await executeWorkflow(ownerId, 'mock-wf', { requestId: reqId }, {
      env: {
        ...process.env,
        WORKSPACE_N8N_WORKFLOWS: JSON.stringify([{ id: 'mock-wf', name: 'Mock WF', url: 'https://n8n.shivpatel.in/webhook/mock-test', key: 'k'.repeat(32) }])
      }
    });
    assert.equal(wfDup.duplicate, true);

    // 5. Master KPIs, Activity, Search, Automation Overview, Dashboard Stats
    const kpis = await masterKpis(ownerId, query);
    assert.ok(Array.isArray(kpis.metrics) && kpis.metrics.length >= 5);
    const act = await masterActivity(ownerId, query);
    assert.equal(act.availability.tasks, 'available');
    assert.equal(act.availability.automation, 'available');
    const srch = await searchRecords(ownerId, 'pg', query);
    assert.ok(Array.isArray(srch));
    const mao = await masterAutomationOverview(new URLSearchParams(`integration=github&page=1`), query);
    assert.equal(mao.availability.summary, 'available');
    assert.equal(mao.availability.history, 'available');
    const ds = await dashboardStats(query);
    assert.ok(ds.counts && Array.isArray(ds.pipeline) && Array.isArray(ds.activity));
    await workflowHealth(query);
    await executionHistory(new URLSearchParams(`workflow_id=${synthWfId}`), query);
  } finally {
    try {
      if (hadPrevSnapshot) {
        await query(
          'INSERT INTO next_control_snapshot (id, collected_ms, payload) VALUES (1, $1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET collected_ms=EXCLUDED.collected_ms, payload=EXCLUDED.payload',
          [prevSnapshot.collected_ms, typeof prevSnapshot.payload === 'string' ? prevSnapshot.payload : JSON.stringify(prevSnapshot.payload)]
        );
      } else {
        await query('DELETE FROM next_control_snapshot WHERE id = 1');
      }
      if (healthCorrs.length) {
        await query('DELETE FROM next_backend_health_history WHERE correlation_id = ANY($1)', [healthCorrs]);
      }
      if (notifCorrs.length) {
        await query('DELETE FROM next_system_notifications WHERE correlation_id = ANY($1)', [notifCorrs]);
      }
      await query('DELETE FROM next_workflow_runs WHERE request_id = $1', [reqId]);
      await query('DELETE FROM next_automation_executions WHERE workflow_id = ANY($1)', [[synthWfId, 'mock-wf']]);
      if (ownerId) {
        await query('DELETE FROM next_automation_audit WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_automation_metadata WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_server_backups WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM next_server_service_ops WHERE owner_id = $1', [ownerId]);
        await query('DELETE FROM users WHERE id = $1', [ownerId]);
        const [r1] = await query('SELECT COUNT(*)::int AS cnt FROM next_automation_executions WHERE workflow_id = ANY($1)', [[synthWfId, 'mock-wf']]);
        const [r2] = await query('SELECT COUNT(*)::int AS cnt FROM next_server_backups WHERE owner_id = $1', [ownerId]);
        const [r3] = await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [ownerId]);
        cleanupDone = Number(r1.cnt) === 0 && Number(r2.cnt) === 0 && Number(r3.cnt) === 0;
      }
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.12 rows cleaned up');
});
