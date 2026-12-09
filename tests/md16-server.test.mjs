import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalServices,
  redactSensitiveText,
  requestServiceOperation,
  sanitizeDockerContainers,
  sanitizeStorageVolumes
} from '../lib/md16-server.mjs';

test('MD-16 redacts sensitive credentials and strips secret env data from Docker containers', () => {
  const red = redactSensitiveText('Authorization: Bearer eyJhbGci.1234 password=mysecret mysql://root:pass@host/db');
  assert.doesNotMatch(red, /eyJhbGci/);
  assert.doesNotMatch(red, /mysecret/);
  assert.doesNotMatch(red, /root:pass/);

  const containers = sanitizeDockerContainers([
    { name: 'shiv-web', image: 'node:24', status: 'Up', health: 'healthy', env: ['DB_PASS=secret'], secrets: 'leak' }
  ]);
  assert.equal(containers.length, 1);
  assert.equal('env' in containers[0], false);
  assert.equal('secrets' in containers[0], false);
});

test('MD-16 keeps filesystems separate and reports unknown services when absent from collector', () => {
  const vols = sanitizeStorageVolumes({ C: { used_gb: 120, total_gb: 500, free_gb: 380 }, WSL: { used_gb: 40, total_gb: 200, free_gb: 160 } });
  assert.equal(vols.length, 2);
  assert.equal(vols[0].scope, 'filesystem_independent_not_host_total');

  const svcs = buildCanonicalServices(null, true);
  assert.equal(svcs.length, 12);
  assert.equal(svcs.find(s => s.name === 'MySQL').status, 'available');
  assert.equal(svcs.find(s => s.name === 'WordPress').status, 'unknown');
});

test('MD-16 blocks non-allowlisted or destructive service operations with audit logging', async () => {
  const audits = [];
  const run = async (sql, params) => { audits.push([sql, params]); return [{ insertId: 1 }]; };

  await assert.rejects(
    () => requestServiceOperation(1, { service_name: 'ArbitraryDaemon', operation_type: 'inspect_status', confirmed: true, reason: 'Check' }, run),
    err => err.status === 403
  );
  await assert.rejects(
    () => requestServiceOperation(1, { service_name: 'MySQL', operation_type: 'restart', confirmed: true, reason: 'Test restart block' }, run),
    err => err.status === 403
  );
  const ok = await requestServiceOperation(1, { service_name: 'MySQL', operation_type: 'inspect_status', confirmed: true, reason: 'Health check' }, run);
  assert.equal(ok.status, 'recorded');
  assert.equal(audits.length, 3);
});
