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

test('P3-19D complete inventory, nested paths and safe execution history', async () => {
  const {collectorAutomationData} = await import('../lib/md17-automation.mjs');
  const now = new Date().toISOString();
  const workflows = Array.from({length:237},(_,i)=>({id:'wf-'+i,name:'Workflow '+i,active:i<22,folder_id:'child'}));
  const snapshot = {source_updated_at:{n8n:now},n8n:{workflows,folders:[{id:'root',name:'Gaming V7'},{id:'child',name:'Workers',parent_id:'root'}],executions:[{id:1,workflow_id:'wf-1',status:'success',started_at:now,stopped_at:now,payload:'secret'},{id:2,workflow_id:'wf-2',status:'crashed'},{id:3,workflow_id:'wf-3',status:'running'},{id:4,workflow_id:'outside',status:'success'}],today:{total:3,success:1,errors:1,running:1}}};
  const result=collectorAutomationData(snapshot);
  assert.equal(result.workflows.length,237);
  assert.equal(result.active,22);
  assert.equal(result.inactive,215);
  assert.equal(result.workflows[0].folder,'Personal / Gaming V7 / Workers');
  assert.deepEqual(result.executions.map(e=>e.status),['succeeded','failed','running']);
  assert.equal(JSON.stringify(result).includes('secret'),false);
  assert.equal(result.fresh,true);
  assert.equal(collectorAutomationData({...snapshot,source_updated_at:{n8n:'2000-01-01'}}).fresh,false);
  const overview=await getAutomationCenterData(1,new URL('http://local/api/admin/automation-center'),{run:async()=>[],readSnapshot:async()=>snapshot});
  assert.equal(overview.workflows.length,237);
  assert.equal(overview.n8n_collector.recent_executions.length,3);
  assert.equal(overview.production_dispatch_enabled,false);
});
test('P3-19D malformed folders and duplicate IDs do not inflate inventory', async()=>{
  const {collectorAutomationData}=await import('../lib/md17-automation.mjs');
  const result=collectorAutomationData({n8n:{folders:[{id:'a',name:'Loop',parent_id:'a'}],workflows:[{id:'x',name:'X',folder_id:'a',active:true},{id:'x',name:'X',folder_id:'a',active:false},{id:'y',name:'Y'}]}});
  assert.equal(result.workflows.length,2);
  assert.equal(result.inactive,1);
  assert.equal(result.unknown,1);
  assert.match(result.workflows[0].folder,/Unresolved/);
  assert.equal(result.fresh,false);
});
