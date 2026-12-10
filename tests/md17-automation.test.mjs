import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAutomationCenterData,
  triggerSyntheticManualRun
} from '../lib/md17-automation.mjs';

test('MD-17 manual trigger blocks production workflows and allows only synthetic tests with confirmation', async () => {
  const logs = [];
  const run = async (sql, params) => {
    if (sql.includes('FROM next_automation_metadata')) return [];
    if (sql.includes('INSERT INTO next_automation_audit')) logs.push(params);
    if (sql.includes('INSERT IGNORE INTO next_automation_executions')) return { affectedRows: 1 };
    if (sql.includes('SELECT * FROM next_automation_executions')) {
      return [{ id: 11, workflow_id: 'synth-probe', integration: 'n8n', status: 'queued', version: 1 }];
    }
    if (sql.includes('UPDATE next_automation_executions')) return { affectedRows: 1 };
    return [];
  };

  await assert.rejects(
    () => triggerSyntheticManualRun(1, { workflow_id: 'prod-n8n-deploy', workflow_name: 'Prod Deploy', idempotency_key: 'key-001', confirm: true, reason: 'Testing block' }, run),
    err => err.status === 403
  );

  const ok = await triggerSyntheticManualRun(1, { workflow_id: 'synth-probe', workflow_name: 'Synthetic Probe', idempotency_key: 'key-002', confirm: true, reason: 'Safe test' }, run);
  assert.equal(ok.synthetic_only, true);
  assert.equal(ok.execution_id, '11');
  assert.equal(logs.length, 2);
});

test('MD-17 overview distinguishes tracked dashboard executions from collector snapshot workflows', async () => {
  const res = await getAutomationCenterData(
    1,
    new URL('http://local/api/admin/automation-center'),
    {
      run: async sql => {
        if (sql.includes('AVG(CASE WHEN status')) return [{ total: 2, succeeded: 1, failed: 1, running: 0, queued: 0, uncertain: 0, cancelled: 0, avg_duration_ms: 250 }];
        if (sql.includes('SELECT COUNT(*) AS count')) return [{ count: 2 }];
        if (sql.includes('SELECT * FROM next_automation_executions')) return [];
        if (sql.includes('GROUP BY workflow_id,integration')) return [];
        if (sql.includes('GROUP BY integration')) return [{ integration: 'n8n', count: 2, failures: 1, avg_ms: 250 }];
        return [];
      },
      readSnapshot: async () => ({
        updated_at: new Date().toISOString(),
        n8n: { workflows: [{ id: 'wf-1', name: 'Job Ingest', active: true }] }
      })
    }
  );
  assert.equal(res.production_dispatch_enabled, false);
  assert.equal(res.tracked_overview.success_rate_percent, 50);
  assert.equal(res.n8n_collector.total_snapshot_workflows, 1);
  assert.match(res.scope_notice, /distinct from n8n/i);
});
