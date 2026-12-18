import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from './db.mjs';

const autopilotUrl = () => (process.env.AUTOPILOT_DESKTOP_URL || 'http://127.0.0.1:8769').replace(/\/+$/, '');
const n8nHealthUrl = () => (process.env.N8N_HEALTH_URL || 'http://127.0.0.1:5678/healthz').trim();
const ALLOWED_APPS = new Set(['notepad', 'calculator']);
const ALLOWED_MODES = new Set(['dry-run', 'live']);
const ALLOWED_WIN_MODES = new Set(['maximized', 'unmaximized']);
const SENSITIVE_WORDS = ['password', '1password', 'bitwarden', 'keepass', 'credential', 'bank', 'powershell', 'cmd', 'regedit', '.env'];

function loadN8nToken() {
  const envTok = (process.env.AUTOPILOT_N8N_INTEGRATION_TOKEN || '').trim();
  if (envTok) return envTok;
  const keyPath = path.join(os.homedir(), '.config', 'freefall', 'n8n.key');
  try {
    if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath, 'utf8').trim();
  } catch {}
  return '';
}

async function fetchJson(url, options = {}, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-store' });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 200) }; }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export function validateDesktopSubmission(input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid desktop task payload.');
  const instruction = String(input.instruction || '').trim();
  if (instruction.length < 1 || instruction.length > 300) {
    throw new HttpError(422, 'Instruction must be 1 to 300 characters.');
  }
  const low = instruction.toLowerCase();
  for (const w of SENSITIVE_WORDS) {
    if (low.includes(w)) throw new HttpError(403, `Blocked sensitive keyword: ${w}`);
  }
  const target_app = String(input.target_app || '').trim().toLowerCase();
  if (!ALLOWED_APPS.has(target_app)) {
    throw new HttpError(422, `target_app must be one of: ${[...ALLOWED_APPS].join(', ')}`);
  }
  const mode = String(input.mode || 'dry-run').trim().toLowerCase();
  if (!ALLOWED_MODES.has(mode)) throw new HttpError(422, 'mode must be dry-run or live.');
  const window_mode = String(input.window_mode || 'maximized').trim().toLowerCase();
  if (!ALLOWED_WIN_MODES.has(window_mode)) throw new HttpError(422, 'window_mode must be maximized or unmaximized.');
  const expected_result = String(input.expected_result || '').trim().slice(0, 200);
  const idempotency_key = String(input.idempotency_key || '').trim() || `dash-${crypto.randomBytes(6).toString('hex')}`;
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(idempotency_key)) {
    throw new HttpError(422, 'Invalid idempotency_key.');
  }
  return { instruction, target_app, expected_result, mode, window_mode, idempotency_key };
}

export async function getDesktopOverview() {
  const token = loadN8nToken();
  const headers = token ? { 'X-N8N-Integration-Token': token } : {};

  let health = { status: 'offline', bridge_online: false, desktop_available: false, desktop_locked: false, proxy_healthy: false, llama_status: 'Unknown' };
  let tasks = [];
  let audit = [];
  let n8nStatus = 'Offline';

  try {
    const h = await fetchJson(`${autopilotUrl()}/api/n8n/health`, { headers }, 2500);
    if (h.ok) health = h.data;
    else if (h.status === 403) health.error = 'Integration token rejected';
  } catch {
    health.error = 'AutoPilot unreachable';
  }

  try {
    const st = await fetchJson(`${autopilotUrl()}/api/state`, {}, 2500);
    if (st.ok && st.data?.desktop) {
      tasks = st.data.desktop.tasks || [];
      audit = st.data.desktop.audit || [];
    }
  } catch {}

  try {
    const n8 = await fetchJson(n8nHealthUrl(), {}, 1500);
    n8nStatus = n8.ok ? 'Healthy' : `HTTP ${n8.status}`;
  } catch {
    n8nStatus = 'Offline';
  }

  return {
    health: {
      autopilot: health.autopilot || (health.status === 'ok' ? 'healthy' : 'offline'),
      freefall_proxy: health.proxy_healthy ? 'Healthy (18082)' : 'Offline',
      bridge_online: Boolean(health.bridge_online),
      desktop_available: Boolean(health.desktop_available),
      desktop_locked: Boolean(health.desktop_locked),
      llama_status: health.llama_status || 'Unknown',
      n8n_status: n8nStatus,
      error: health.error || '',
    },
    tasks,
    audit,
    allowed_apps: [...ALLOWED_APPS],
    local_approval_url: 'http://127.0.0.1:8769/',
  };
}

export async function submitDesktopTask(input) {
  const token = loadN8nToken();
  if (!token) throw new HttpError(503, 'Desktop integration token not configured on server.');
  const task = validateDesktopSubmission(input);

  // Fail closed when bridge is unavailable or desktop is locked for live tasks
  const overview = await getDesktopOverview();
  if (overview.health.autopilot !== 'healthy') {
    throw new HttpError(503, 'Fail closed: AutoPilot backend is offline.');
  }
  if (!overview.health.bridge_online) {
    throw new HttpError(503, 'Fail closed: Windows Freefall Bridge is offline.');
  }
  if (task.mode === 'live' && (!overview.health.desktop_available || overview.health.desktop_locked)) {
    throw new HttpError(409, 'Fail closed: Windows desktop session is unavailable or locked.');
  }

  const res = await fetchJson(`${autopilotUrl()}/api/n8n/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-N8N-Integration-Token': token },
    body: JSON.stringify({
      ...task,
      workflow_id: 'shivpatel-dashboard',
      execution_id: task.idempotency_key,
    }),
  });
  if (!res.ok) throw new HttpError(res.status >= 400 ? res.status : 502, res.data?.error || 'Failed to submit desktop task.');
  return res.data;
}

export async function cancelDesktopTask(taskId) {
  const token = loadN8nToken();
  if (!token) throw new HttpError(503, 'Desktop integration token not configured on server.');
  const id = String(taskId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(422, 'Invalid task_id.');
  const res = await fetchJson(`${autopilotUrl()}/api/n8n/tasks/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-N8N-Integration-Token': token },
    body: JSON.stringify({ workflow_id: 'shivpatel-dashboard' }),
  });
  if (!res.ok) throw new HttpError(res.status >= 400 ? res.status : 502, res.data?.error || 'Failed to cancel task.');
  return res.data;
}

export async function emergencyStopDesktop() {
  const overview = await getDesktopOverview();
  const active = (overview.tasks || []).filter(t => !['Completed', 'Failed', 'Rejected', 'Cancelled', 'Timed out', 'Blocked'].includes(t.status));
  const cancelled = [];
  for (const t of active) {
    try {
      await cancelDesktopTask(t.task_id);
      cancelled.push(t.task_id);
    } catch {}
  }
  return { cancelled_count: cancelled.length, cancelled_ids: cancelled };
}
