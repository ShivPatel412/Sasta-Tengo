import { timingSafeEqual } from 'node:crypto';
import { HttpError, query } from './db.mjs';
import { dialectSql } from './dialect-sql.mjs';

export function feedAuth(request, env = process.env) {
  const key = env.CONTROL_ROOM_PUSH_KEY;
  if (!key || key.length < 32) throw new HttpError(503, 'Status upload is not configured.');
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${key}`);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new HttpError(401, 'Unauthorized.');
}

// Only bounded, explicitly typed monitoring fields may cross the collector boundary.
export function cleanServerHealth(value, now = Date.now()) {
  const at = Date.parse(value?.sampled_at);
  if (!Number.isFinite(at) || at > now + 30000) return undefined;
  const result = { sampled_at: new Date(at).toISOString() };
  const finite = (v, max) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
  for (const key of ['mysql', 'tunnel']) {
    const v = value[key];
    if (v && ['available', 'unavailable', 'unknown', 'running', 'stopped', 'failed'].includes(v.status)) {
      result[key] = { status: v.status, latency_ms: finite(v.latency_ms, 60000) };
    }
  }
  if (value.gpu && typeof value.gpu === 'object') {
    const g = value.gpu;
    result.gpu = {
      utilization_percent: finite(g.utilization_percent, 100),
      used_mib: finite(g.used_mib, 1048576),
      total_mib: finite(g.total_mib, 1048576),
      temp_c: finite(g.temp_c, 150),
      power_w: finite(g.power_w, 2000),
      power_limit_w: finite(g.power_limit_w, 2000)
    };
    if (result.gpu.used_mib > result.gpu.total_mib) result.gpu.used_mib = null;
  }
  const tls = value.tls;
  const tlsAt = Date.parse(tls?.checked_at);
  if (Number.isFinite(tlsAt) && tlsAt <= now + 30000 && typeof tls.verified === 'boolean') {
    result.tls = { checked_at: new Date(tlsAt).toISOString(), verified: tls.verified, days_remaining: finite(tls.days_remaining, 36500) };
  }
  return result;
}

export function cleanSnapshot(data, now = Date.now()) {
  const time = Date.parse(data?.updated_at);
  if (!Number.isFinite(time) || time > now + 30000 || !Array.isArray(data?.n8n?.workflows)) throw new HttpError(422, 'Invalid status snapshot.');
  if(data.n8n.scope?.project_id!=='UWCIZeLCvuUGM9uC'||data.n8n.scope?.folder_id!==null)throw new HttpError(422,'Waiting for Personal workspace status.');
  const clean = Object.fromEntries(['updated_at','source_updated_at','n8n','codex','storage','services','errors','automations'].filter(key => key in data).map(key => [key, data[key]]));
  const health = cleanServerHealth(data.server_health, now);
  if (health) clean.server_health = health;
  return clean;
}

export async function saveSnapshot(input, run = query) {
  const data = cleanSnapshot(input);
  const time = Date.parse(data.updated_at);
  if (Date.now() - time > 120000) throw new HttpError(422, 'Status snapshot is stale.');
  await run(dialectSql(
    `INSERT INTO next_control_snapshot (id,collected_ms,payload) VALUES (1,?,?) ON DUPLICATE KEY UPDATE payload=IF(VALUES(collected_ms)>collected_ms,VALUES(payload),payload),collected_ms=GREATEST(collected_ms,VALUES(collected_ms))`,
    `INSERT INTO next_control_snapshot (id,collected_ms,payload) VALUES (1,$1,$2::jsonb) ON CONFLICT (id) DO UPDATE SET payload=CASE WHEN EXCLUDED.collected_ms>next_control_snapshot.collected_ms THEN EXCLUDED.payload ELSE next_control_snapshot.payload END,collected_ms=GREATEST(next_control_snapshot.collected_ms,EXCLUDED.collected_ms)`
  ), [time, JSON.stringify(data)]);
}

export async function storedSnapshot(run = query) {
  const [row] = await run('SELECT payload FROM next_control_snapshot WHERE id=1');
  if (!row) throw new HttpError(503, 'Waiting for the PC status collector.');
  return cleanSnapshot(typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload);
}
