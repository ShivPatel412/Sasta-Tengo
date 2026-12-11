import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalServices,
  databaseMonitoring,
  getServerOverview,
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

  const svcs = buildCanonicalServices(null, true, false);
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

test('MD-16 PostgreSQL primary probe never attributes latency or health to legacy MySQL', async () => {
  const calls = [];
  const result = await getServerOverview(1, {
    pg: true,
    run: async sql => { calls.push(sql); return []; },
    readSnapshot: async () => null,
    healthFn: async () => ({ alerts: [] })
  });
  assert.equal(result.databases.primary, 'postgres');
  assert.equal(result.databases.postgres.status, 'available');
  assert.ok(Number.isFinite(result.databases.postgres.latency_ms));
  assert.equal(result.databases.mysql.status, 'unknown');
  assert.equal(result.databases.mysql.latency_ms, null);
  assert.equal(result.databases.mysql.verified, false);
  assert.deepEqual(result.services.find(s => s.name === 'PostgreSQL'), result.databases.postgres);
  assert.ok(calls.every(sql => /^SELECT /i.test(sql)));
});

test('MD-16 failed primary probe cannot be overridden by collector', async () => {
  const snap = { updated_at: new Date().toISOString(), services: { postgres: { status: 'available' } } };
  const result = await getServerOverview(1, {
    pg: true,
    run: async sql => { if (sql === 'SELECT 1 AS ok') throw Error('offline'); return []; },
    readSnapshot: async () => snap,
    healthFn: async () => ({ alerts: ['DATABASE_UNAVAILABLE'] })
  });
  assert.equal(result.databases.postgres.status, 'unavailable');
  assert.equal(result.databases.postgres.latency_ms, null);
  assert.equal(result.databases.mysql.status, 'unknown');
});

test('MD-16 legacy telemetry is fresh-only and MySQL mode remains compatible', () => {
  const snap = { updated_at: new Date().toISOString(), services: { mysql: { status: 'available' }, postgres: { status: 'available' } } };
  const pg = databaseMonitoring(snap, true, 4, true);
  assert.equal(pg.mysql.source, 'verified_collector');
  assert.equal(pg.mysql.read_only_probe, false);
  assert.equal(pg.mysql.latency_ms, null);
  const stale = databaseMonitoring({ ...snap, updated_at: '2000-01-01T00:00:00Z' }, true, 4, true);
  assert.equal(stale.mysql.status, 'unknown');
  assert.equal(stale.mysql.verified, false);
  const mysql = databaseMonitoring(snap, true, 7, false);
  assert.equal(mysql.primary, 'mysql');
  assert.equal(mysql.mysql.latency_ms, 7);
  assert.equal(mysql.postgres.role, 'legacy');
  assert.equal(mysql.postgres.latency_ms, null);
});
