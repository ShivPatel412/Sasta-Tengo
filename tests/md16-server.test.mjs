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

test('P3-19C fresh array inventory maps exact containers without asserting application health', () => {
  const snapshot = { updated_at: new Date().toISOString(), services: [
    { name: 'sasta-tengo-postgres-candidate', state: 'running', status: 'Up (healthy)' },
    { name: 'design-studio-dev-web-1', state: 'exited' },
    { name: 'design-studio-dev-api-1', state: 'exited' },
    { name: 'design-studio-dev-db-1', state: 'exited' }
  ] };
  const services = buildCanonicalServices(snapshot, true, true);
  assert.equal(services.find(s => s.name === 'SHIV OS Studio').status, 'containers_running');
  assert.equal(services.find(s => s.name === 'SHIV OS Studio').verified, false);
  assert.equal(services.find(s => s.name === 'Design Studio').status, 'containers_stopped');
  assert.equal(services.find(s => s.name === 'Gaming V7').status, 'unknown');
  assert.equal(sanitizeDockerContainers(snapshot.services)[0].health, 'healthy');
  assert.equal(buildCanonicalServices({...snapshot, updated_at:'2000-01-01'},true,true).find(s=>s.name==='SHIV OS Studio').status,'unknown');
});

test('P3-19C independent telemetry preserves latency and rejects stale samples', async () => {
  const now = new Date().toISOString();
  const snapshot = { updated_at: now, services: [], server_health: {
    sampled_at: now, mysql: { status: 'available', latency_ms: 62.04 },
    windows: { model: 'CPU model', cpu_percent: 31, logical_cores: 16, ram_used_mib: 8192, ram_total_mib: 16384 },
    wsl: { cpu_percent: 13, cores_percent: [5, 21], ram_used_mib: 2048, ram_total_mib: 8192 },
    volumes: [{ mount: '/mnt/c', scope: 'Windows drive', health: 'healthy', used_gb: 75, total_gb: 100, free_gb: 25 }],
    tunnel: { status: 'running' },
    gpu: { fan_percent: 70, fans: [{number:1,rpm:1627},{number:2,rpm:1773}], graphics_clock_mhz: 1200, used_mib: 3422, total_mib: 10240, temp_c: 40.1, power_w: 38.88, power_limit_w: 370 },
    tls: { checked_at: now, verified: true, days_remaining: 359.43 }
  }};
  const read = snap => getServerOverview(1,{pg:true,run:async()=>[],readSnapshot:async()=>snap,healthFn:async()=>({alerts:[]})});
  const fresh = await read(snapshot);
  assert.equal(fresh.databases.mysql.latency_ms,62.04);
  assert.equal(fresh.gpu.temp_c,40.1);
  assert.equal(fresh.gpu.fan_percent,70);
  assert.deepEqual(fresh.gpu.fans.map(fan=>fan.rpm),[1627,1773]);
  assert.equal(fresh.cpu.windows_host_percent,31);
  assert.deepEqual(fresh.cpu.wsl_cores_percent,[5,21]);
  assert.equal(fresh.ram.windows_used_mib,8192);
  assert.equal(fresh.storage_volumes[0].free_gb,25);
  assert.equal(fresh.storage_volumes[0].health,'healthy');
  assert.equal(fresh.storage_fresh,true);
  assert.equal(fresh.tunnel.status,'running');
  assert.equal(fresh.origin_tls.verified,true);
  const stale = await read({...snapshot,server_health:{...snapshot.server_health,sampled_at:'2000-01-01'}});
  assert.equal(stale.databases.mysql.status,'unknown');
  assert.equal(stale.gpu.available,false);
  assert.equal(stale.tunnel.status,'unknown');
  assert.equal(stale.gpu.fan_percent,null);
  assert.deepEqual(stale.gpu.fans,[]);
  assert.equal(stale.cpu.windows_host_percent,null);
  assert.equal(stale.storage_fresh,false);
  assert.equal(stale.storage_volumes[0].free_gb,25);
  assert.equal(stale.origin_tls.verified,null);
});

test('P3-19C snapshot sanitizer drops unexpected host data', async () => {
  const {cleanServerHealth} = await import('../lib/control-feed.mjs');
  const now = Date.now();
  const clean = cleanServerHealth({sampled_at:new Date(now).toISOString(),password:'secret',mysql:{status:'available',latency_ms:12,password:'secret'},gpu:{temp_c:999,power_w:40,fan_percent:101,fans:[{number:2,rpm:1500,secret:"secret"},{number:1,rpm:0},{number:9,rpm:1200},{number:3,rpm:-10}]},wsl:{cores_percent:[23,-1,200],ram_used_mib:900,ram_total_mib:800},volumes:[{mount:'/mnt/c',used_gb:75,health:'healthy'},{mount:'/mnt/d',health:'unexpected'},{mount:'/',health:'healthy'},{mount:'/private'}]},now);
  assert.equal(clean.mysql.latency_ms,12);
  assert.equal(clean.gpu.temp_c,null);
  assert.equal(clean.gpu.power_w,40);
  assert.equal(clean.gpu.fan_percent,null);
  assert.deepEqual(clean.gpu.fans,[{number:1,rpm:0},{number:2,rpm:1500}]);
  assert.deepEqual(clean.wsl.cores_percent,[23,null,null]);
  assert.equal(clean.wsl.ram_used_mib,null);
  assert.deepEqual(clean.volumes.map(v=>[v.mount,v.health]),[['/mnt/c','healthy'],['/mnt/d',null],['/',null]]);
  assert.equal(JSON.stringify(clean).includes('secret'),false);
  assert.equal(cleanServerHealth({sampled_at:new Date(now+60000).toISOString()},now),undefined);
});
