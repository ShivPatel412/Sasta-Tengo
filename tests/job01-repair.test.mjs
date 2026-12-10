import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { repairJob01Workflow } from '../scripts/phase5/repair-job01-workflow.mjs';

test('repairJob01Workflow rewrites all legacy www.shivpatel.in job-hunter endpoints cleanly', async () => {
  const sample = {
    id: 'E25st6cd3sl4pa2r',
    name: 'JOB-01-Discover - Multi Portal Collector',
    nodes: [
      { name: 'Save Remote OK jobs', parameters: { url: 'https://www.shivpatel.in/api/job-hunter/ingest' } },
      { name: 'Recover Score backlog', parameters: { url: 'https://www.shivpatel.in/api/job-hunter/recovery?mode=score' } },
      { name: 'Queue failure for review', parameters: { url: 'https://www.shivpatel.in/api/job-hunter/agent-tasks' } },
      { name: 'Remote OK API', parameters: { url: 'https://remoteok.com/api' } }
    ]
  };

  const { workflow, replaced } = repairJob01Workflow(sample, { targetOrigin: 'https://studio.shivpatel.in' });
  assert.equal(replaced.length, 3);
  assert.equal(workflow.nodes[0].parameters.url, 'https://studio.shivpatel.in/api/job-hunter/ingest');
  assert.equal(workflow.nodes[1].parameters.url, 'https://studio.shivpatel.in/api/job-hunter/recovery?mode=score');
  assert.equal(workflow.nodes[2].parameters.url, 'https://studio.shivpatel.in/api/job-hunter/agent-tasks');
  assert.equal(workflow.nodes[3].parameters.url, 'https://remoteok.com/api');
});

test('staged JOB-01 repaired artifact contains all 9 rewritten URLs and zero www.shivpatel.in API refs', async () => {
  const raw = JSON.parse(
    await readFile(resolve(import.meta.dirname, '../deployment/phase5/n8n/JOB-01-Discover-repaired.json'), 'utf8')
  );
  const urls = (raw.nodes || []).map(n => n?.parameters?.url).filter(Boolean);
  assert.equal(urls.filter(u => u.startsWith('https://www.shivpatel.in/api/')).length, 0);
  assert.equal(urls.filter(u => u.startsWith('https://studio.shivpatel.in/api/job-hunter/')).length, 9);
});
