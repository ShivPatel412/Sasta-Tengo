import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query } from './db.mjs';
import { dialectSql, insertedId, isPg } from './dialect-sql.mjs';
import { backendHealth, captureHealth, collectorHealth, resourceSnapshot } from './backend-monitoring.mjs';
import { isDriveHealth, storedSnapshot } from './control-feed.mjs';

export const CANONICAL_SERVICES = Object.freeze([
  'SHIV OS Studio',
  'shivpatel.in',
  'n8n',
  'MySQL',
  'PostgreSQL',
  'Gaming V7',
  'Design Studio',
  'WordPress',
  'Homarr',
  'Dockhand',
  'ServerOS',
  'Traefik'
]);

export const ALLOWLISTED_SERVICE_TARGETS = new Set([
  'SHIV OS Studio',
  'shivpatel.in',
  'n8n',
  'MySQL',
  'PostgreSQL',
  'Gaming V7',
  'ServerOS',
  'Traefik'
]);

export const backupCreateSchema = z.object({
  backup_name: z.string().trim().min(1).max(180),
  target_scope: z.string().trim().min(1).max(120),
  storage_location: z.string().trim().max(255).default(''),
  byte_size: z.number().int().min(0).default(0),
  checksum_sha256: z.string().trim().regex(/^([a-f0-9]{64})?$/i, 'Invalid SHA-256 checksum.').default(''),
  recorded_at: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?Z?$/).optional()
}).strict();

export const serviceOperationSchema = z.object({
  service_name: z.string().trim().min(1).max(80),
  operation_type: z.enum(['inspect_status', 'restart', 'stop', 'deploy']),
  confirmed: z.boolean(),
  reason: z.string().trim().min(3).max(500)
}).strict();

export function redactSensitiveText(input) {
  let out = String(input ?? '');
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/(password|secret|token|api[_-]?key|authorization)\s*[:=]\s*["']?[^\s"',;]+["']?/gi, '$1=[REDACTED]');
  out = out.replace(/mysql:\/\/[^\s]+/gi, 'mysql://[REDACTED]');
  out = out.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, 'postgres://[REDACTED]');
  return out;
}

export function collectorContainers(snapshot) {
  const services = snapshot?.services;
  return Array.isArray(services) ? services : Array.isArray(services?.containers) ? services.containers : [];
}

const containerTargets = {
  'SHIV OS Studio': ['sasta-tengo-postgres-candidate'],
  n8n: ['n8n'],
  MySQL: ['shiv-master-mysql'],
  PostgreSQL: ['postgres_shared'],
  'Design Studio': ['design-studio-dev-web-1', 'design-studio-dev-api-1', 'design-studio-dev-db-1'],
  WordPress: ['wordpress', 'wordpress-db'],
  Homarr: ['homarr'],
  Dockhand: ['dockhand'],
  ServerOS: ['shiv-serveros-web-1', 'shiv-serveros-gateway-1', 'shiv-serveros-db-1', 'shiv-serveros-redis-1', 'shiv-serveros-queue-1', 'shiv-serveros-scheduler-1'],
  Traefik: ['traefik']
};

function containerService(snapshot, name) {
  const targets = containerTargets[name] || [];
  const entries = collectorContainers(snapshot);
  const matches = targets.map(target => entries.find(c => c?.name === target));
  if (!targets.length || matches.some(c => !c)) return null;
  const states = matches.map(c => String(c.state || '').toLowerCase());
  if (states.some(s => !['running', 'exited', 'dead', 'paused', 'restarting', 'created'].includes(s))) return null;
  return {
    status: states.every(s => s === 'running') ? 'containers_running' : states.every(s => ['exited', 'dead'].includes(s)) ? 'containers_stopped' : 'containers_not_all_running',
    source: 'collector_container_state',
    latency_ms: null,
    verified: false
  };
}

export function sanitizeDockerContainers(rawContainers) {
  if (!Array.isArray(rawContainers)) return [];
  return rawContainers.slice(0, 60).map(c => ({
    name: String(c?.name || 'unknown').slice(0, 120),
    image: String(c?.image || '').slice(0, 180),
    status: String(c?.status || 'unknown').slice(0, 80),
    state: String(c?.state || 'unknown').slice(0, 40),
    health: String(c?.health || String(c?.status || '').match(/\((healthy|unhealthy|health: starting)\)/)?.[1] || 'unknown').slice(0, 40),
    uptime: String(c?.uptime || '').slice(0, 80),
    cpu_percent: typeof c?.cpu_percent === 'number' && Number.isFinite(c.cpu_percent) ? c.cpu_percent : null,
    memory_mib: typeof c?.memory_mib === 'number' && Number.isFinite(c.memory_mib) ? c.memory_mib : null
  }));
}

export function sanitizeStorageVolumes(rawStorage) {
  if (!rawStorage || typeof rawStorage !== 'object') return [];
  const list = Array.isArray(rawStorage)
    ? rawStorage
    : Object.entries(rawStorage).map(([mount, info]) => ({ mount, ...(info || {}) }));
  return list.slice(0, 16).map(v => ({
    mount: String(v.mount || v.drive || v.label || 'unknown').slice(0, 60),
    scope: String(v.scope || 'filesystem_independent_not_host_total'),
    used_gb: typeof v.used_gb === 'number' && Number.isFinite(v.used_gb) ? v.used_gb : null,
    total_gb: typeof v.total_gb === 'number' && Number.isFinite(v.total_gb) ? v.total_gb : null,
    ...(isDriveHealth(v.health) && { health: v.health }),
    free_gb: typeof v.free_gb === 'number' && Number.isFinite(v.free_gb) ? v.free_gb : null
  }));
}

export function freshServerHealth(snapshot, now = Date.now()) {
  const health = snapshot?.server_health;
  const at = Date.parse(health?.sampled_at);
  return collectorHealth(snapshot, now).fresh && Number.isFinite(at) && at <= now + 30000 && now - at < 120000 ? health : null;
}

export function databaseMonitoring(snapshot, healthy, latencyMs, pg = isPg(), fresh = collectorHealth(snapshot).fresh) {
  const primary = pg ? 'postgres' : 'mysql';
  const databases = {};
  for (const [key, name] of [['mysql', 'MySQL'], ['postgres', 'PostgreSQL']]) {
    const active = key === primary;
    const independent = fresh ? freshServerHealth(snapshot)?.[key] : null;
    const reported = independent || (fresh ? snapshot?.services?.[key] : null);
    const status = typeof reported?.status === 'string' && reported.status.trim() ? reported.status.slice(0, 40) : 'unknown';
    databases[key] = {
      name,
      role: active ? 'primary' : 'legacy',
      status: active ? (healthy ? 'available' : 'unavailable') : status,
      source: active ? 'read_only_app_ping' : status !== 'unknown' ? 'verified_collector' : 'collector_unavailable',
      latency_ms: active ? (healthy ? latencyMs : null) : independent?.status === 'available' && Number.isFinite(independent.latency_ms) ? independent.latency_ms : null,
      read_only_probe: active,
      verified: active || status !== 'unknown'
    };
  }
  return { primary, ...databases };
}

export function buildCanonicalServices(snapshot, healthy, pg = isPg(), latencyMs = null) {
  const databases = databaseMonitoring(snapshot, healthy, latencyMs, pg);
  const fresh = collectorHealth(snapshot).fresh;
  const recorded = fresh && snapshot?.services && !Array.isArray(snapshot.services) && typeof snapshot.services === 'object' ? snapshot.services : {};
  const mapList = Array.isArray(recorded.catalog) ? recorded.catalog : [];
  const byName = new Map(mapList.map(item => [String(item?.name || '').toLowerCase(), item]));

  return CANONICAL_SERVICES.map(name => {
    if (name === 'MySQL' || name === 'PostgreSQL') {
      return { ...databases[name === 'MySQL' ? 'mysql' : 'postgres'] };
    }
    const found = byName.get(name.toLowerCase()) || recorded[name] || recorded[name.toLowerCase()];
    if (found && typeof found === 'object') {
      return {
        name,
        status: String(found.status || 'unknown').slice(0, 40),
        source: 'verified_collector',
        latency_ms: typeof found.latency_ms === 'number' ? found.latency_ms : null,
        verified: true
      };
    }
    if (name === 'n8n' && collectorHealth(snapshot).n8n.status === 'reported_online') {
      return {
        name,
        status: 'reported_online',
        source: 'verified_collector',
        latency_ms: null,
        verified: true
      };
    }
    const container = fresh ? containerService(snapshot, name) : null;
    if (container) return { name, ...container };
    return {
      name,
      status: 'unknown',
      source: 'not_reported_by_collector',
      latency_ms: null,
      verified: false
    };
  });
}

export async function getServerOverview(owner, { run = query, readSnapshot = storedSnapshot, healthFn = backendHealth, pg = isPg() } = {}) {
  const pingStart = performance.now();
  let databaseOk = true;
  let databaseLatencyMs = null;
  try {
    await run('SELECT 1 AS ok');
    databaseLatencyMs = Math.max(0, Math.round((performance.now() - pingStart) * 100) / 100);
  } catch {
    databaseOk = false;
  }

  let snap = null;
  let collectorConnected = false;
  try {
    snap = await readSnapshot();
    collectorConnected = true;
  } catch {
    snap = null;
  }

  const col = collectorHealth(snap);
  const res = resourceSnapshot();
  const baseHealth = await healthFn({ run, readSnapshot }).catch(() => null);
  const serverHealth = freshServerHealth(snap);
  const gpu = serverHealth?.gpu;
  const tls = serverHealth?.tls;
  const tlsTime = Date.parse(tls?.checked_at);
  const tlsFresh = Number.isFinite(tlsTime) && tlsTime <= Date.now() + 30000 && Date.now() - tlsTime < 86400000;
  const hostMetrics = col.fresh ? snap?.services?.host || {} : {};
  const windows = serverHealth?.windows;
  const wsl = serverHealth?.wsl;
  const volumes = serverHealth?.volumes || snap?.server_health?.volumes;
  const legacyStorage = snap?.storage;
  const legacyVolumes = Number.isFinite(legacyStorage?.total)
    ? [{ mount: '/mnt/c', scope: 'Windows drive', ...Object.fromEntries(
      ['total', 'used', 'free'].map(key => [`${key}_gb`, Number.isFinite(legacyStorage[key]) ? legacyStorage[key] / 1e9 : null])
    ) }]
    : legacyStorage;

  const databases = databaseMonitoring(snap, databaseOk, databaseLatencyMs, pg, col.fresh);
  const services = buildCanonicalServices(snap, databaseOk, pg, databaseLatencyMs);

  const [historyRows, backupRows, opRows] = await Promise.all([
    run('SELECT id, correlation_id, status, created_at FROM next_backend_health_history ORDER BY id DESC LIMIT 20', []).catch(() => []),
    run(dialectSql('SELECT * FROM next_server_backups WHERE owner_id=? ORDER BY recorded_at DESC, id DESC LIMIT 20', 'SELECT * FROM next_server_backups WHERE owner_id=$1 ORDER BY recorded_at DESC, id DESC LIMIT 20'), [owner]).catch(() => []),
    run(dialectSql('SELECT * FROM next_server_service_ops WHERE owner_id=? ORDER BY id DESC LIMIT 20', 'SELECT * FROM next_server_service_ops WHERE owner_id=$1 ORDER BY id DESC LIMIT 20'), [owner]).catch(() => [])
  ]);

  return {
    checked_at: new Date().toISOString(),
    collector: {
      connected: collectorConnected,
      fresh: col.fresh,
      updated_at: col.updated,
      n8n: col.n8n
    },
    cpu: {
      model: windows?.model || wsl?.model || null,
      windows_clock_mhz: windows?.clock_mhz ?? null,
      windows_logical_cores: windows?.logical_cores ?? null,
      wsl_cores_percent: wsl?.cores_percent ?? [],
      process_percent: res.cpu.process_percent,
      container_logical_cores: res.cpu.reported_logical_cores,
      wsl_percent: wsl?.cpu_percent ?? hostMetrics.wsl_cpu_percent ?? null,
      windows_host_percent: windows?.cpu_percent ?? hostMetrics.windows_cpu_percent ?? null,
      scope_note: 'Application process metrics are distinct from WSL2 and Windows host telemetry.'
    },
    ram: {
      container_os_total_bytes: res.memory.reported_os_total,
      container_os_free_bytes: res.memory.reported_os_free,
      process_rss_bytes: res.memory.process.rss,
      wsl_used_mib: wsl?.ram_used_mib ?? hostMetrics.wsl_ram_used_mib ?? null,
      wsl_total_mib: wsl?.ram_total_mib ?? hostMetrics.wsl_ram_total_mib ?? null,
      windows_used_mib: windows?.ram_used_mib ?? hostMetrics.windows_ram_used_mib ?? null,
      windows_total_mib: windows?.ram_total_mib ?? hostMetrics.windows_ram_total_mib ?? null
    },
    gpu: {
      fresh: Boolean(gpu),
      available: Boolean(gpu && Number.isFinite(gpu.total_mib) && gpu.total_mib > 0 && Number.isFinite(gpu.used_mib)),
      model: gpu?.model ?? null,
      fan_percent: gpu?.fan_percent ?? null,
      fans: gpu?.fans ?? [],
      graphics_clock_mhz: gpu?.graphics_clock_mhz ?? null,
      memory_clock_mhz: gpu?.memory_clock_mhz ?? null,
      memory_controller_percent: gpu?.memory_controller_percent ?? null,
      utilization_percent: gpu?.utilization_percent ?? null,
      used_mib: gpu?.used_mib ?? null,
      total_mib: gpu?.total_mib ?? null,
      temp_c: gpu?.temp_c ?? null,
      power_w: gpu?.power_w ?? null,
      power_limit_w: gpu?.power_limit_w ?? null
    },
    origin_tls: { verified: tlsFresh ? tls.verified : null, checked_at: tlsFresh ? tls.checked_at : null, days_remaining: tlsFresh ? tls.days_remaining : null },
    storage_fresh: volumes ? Boolean(serverHealth?.volumes) : col.fresh,
    storage_volumes: sanitizeStorageVolumes(volumes?.length ? volumes : legacyVolumes),
    docker_containers: sanitizeDockerContainers(col.fresh ? collectorContainers(snap) : []),
    databases,
    tunnel: serverHealth?.tunnel
      ? { status: serverHealth.tunnel.status, source: 'collector_systemd_state', modifiable: false }
      : col.fresh && snap?.services?.tunnel
      ? { status: String(snap.services.tunnel.status || 'unknown'), source: 'verified_collector', modifiable: false }
      : { status: 'unknown', source: 'collector_unavailable', modifiable: false },
    services,
    alerts: Array.isArray(baseHealth?.alerts) ? baseHealth.alerts : [],
    health_history: historyRows.map(h => ({ ...h, id: String(h.id) })),
    backups: backupRows.map(b => ({
      ...b,
      id: String(b.id),
      byte_size: Number(b.byte_size),
      restoration_verified: Boolean(b.restoration_verified)
    })),
    service_operations: opRows.map(o => ({ ...o, id: String(o.id) })),
    controls: {
      unrestricted_shell_disabled: true,
      docker_socket_mounted: false,
      destructive_actions_disabled: true
    }
  };
}

export async function getRedactedLogs(owner, { run = query, readSnapshot = storedSnapshot } = {}) {
  const history = await run('SELECT id, correlation_id, status, payload, created_at FROM next_backend_health_history ORDER BY id DESC LIMIT 30', []).catch(() => []);
  let snapErrors = [];
  try {
    const snap = await readSnapshot();
    if (Array.isArray(snap?.errors)) snapErrors = snap.errors;
  } catch { /* collector optional */ }

  const logs = [];
  for (const h of history) {
    logs.push({
      source: 'backend_health_history',
      timestamp: h.created_at,
      level: h.status === 'healthy' ? 'info' : 'warning',
      message: redactSensitiveText(`Health check ${h.correlation_id}: status=${h.status}`)
    });
  }
  for (const err of snapErrors.slice(0, 40)) {
    logs.push({
      source: 'collector_errors',
      timestamp: typeof err?.at === 'string' ? err.at : null,
      level: 'error',
      message: redactSensitiveText(typeof err === 'string' ? err : JSON.stringify(err)).slice(0, 400)
    });
  }

  return { data: logs.slice(0, 80), redacted: true };
}

export async function captureServerSnapshotHealth({ run = query, readSnapshot = storedSnapshot } = {}) {
  const health = await captureHealth({ run, readSnapshot });
  if (health.alerts.length) {
    for (const code of health.alerts.slice(0, 5)) {
      const corr = createHash('sha256').update(`server:${code}:${new Date().toISOString().slice(0, 13)}`).digest('hex');
      const uuid = `${corr.slice(0, 8)}-${corr.slice(8, 12)}-4${corr.slice(13, 16)}-a${corr.slice(17, 20)}-${corr.slice(20, 32)}`;
      await run(dialectSql(
        "INSERT IGNORE INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
        "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (code, correlation_id) DO NOTHING"
      ), [String(code).slice(0, 40), uuid]).catch(() => {});
    }
  }
  return { ok: true, status: health.status, alerts: health.alerts, correlation_id: health.correlation_id };
}

export async function recordBackupMetadata(owner, rawInput, run = query) {
  const pg = isPg();
  const input = backupCreateSchema.parse(rawInput);
  const res = await run(dialectSql(`
    INSERT INTO next_server_backups (
      owner_id, backup_name, target_scope, storage_location, byte_size, checksum_sha256,
      restoration_verified, verification_note, recorded_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 'Fresh backup restoration remains unverified', ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_server_backups (
      owner_id, backup_name, target_scope, storage_location, byte_size, checksum_sha256,
      restoration_verified, verification_note, recorded_at, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, false, 'Fresh backup restoration remains unverified', $7, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, input.backup_name, input.target_scope, input.storage_location,
    input.byte_size, input.checksum_sha256.toLowerCase(),
    input.recorded_at ? input.recorded_at.replace('T', ' ').replace('Z', '') : new Date().toISOString().slice(0, 19).replace('T', ' ')
  ]);
  const [row] = await run(dialectSql('SELECT * FROM next_server_backups WHERE id=? AND owner_id=?', 'SELECT * FROM next_server_backups WHERE id=$1 AND owner_id=$2'), [insertedId(res, pg), owner]);
  return { backup: { ...row, id: String(row.id), restoration_verified: Boolean(row.restoration_verified) } };
}

export async function requestServiceOperation(owner, rawInput, run = query) {
  const input = serviceOperationSchema.parse(rawInput);
  if (!input.confirmed) {
    throw new HttpError(400, 'Explicit operator confirmation is required.');
  }
  const corr = randomUUID();
  if (!ALLOWLISTED_SERVICE_TARGETS.has(input.service_name)) {
    await run(dialectSql(`
      INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
      VALUES (?, ?, ?, 'blocked_by_policy', ?, ?, UTC_TIMESTAMP())
    `, `
      INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
      VALUES ($1, $2, $3, 'blocked_by_policy', $4, $5, CURRENT_TIMESTAMP)
    `), [owner, input.service_name, input.operation_type, 'Service is not in operation allowlist.', corr]);
    throw new HttpError(403, 'Service target is not allowlisted for controlled operations.');
  }

  if (input.operation_type !== 'inspect_status') {
    await run(dialectSql(`
      INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
      VALUES (?, ?, ?, 'blocked_by_policy', ?, ?, UTC_TIMESTAMP())
    `, `
      INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
      VALUES ($1, $2, $3, 'blocked_by_policy', $4, $5, CURRENT_TIMESTAMP)
    `), [owner, input.service_name, input.operation_type, `${input.operation_type} disabled during Phase 5 acceptance`, corr]);
    throw new HttpError(403, `Controlled operation '${input.operation_type}' is disabled during acceptance to protect services.`);
  }

  await run(dialectSql(`
    INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
    VALUES (?, ?, 'inspect_status', 'recorded', ?, ?, UTC_TIMESTAMP())
  `, `
    INSERT INTO next_server_service_ops (owner_id, service_name, operation_type, status, reason, correlation_id, created_at)
    VALUES ($1, $2, 'inspect_status', 'recorded', $3, $4, CURRENT_TIMESTAMP)
  `), [owner, input.service_name, input.reason, corr]);
  return { ok: true, status: 'recorded', service_name: input.service_name, operation_type: 'inspect_status', correlation_id: corr };
}
