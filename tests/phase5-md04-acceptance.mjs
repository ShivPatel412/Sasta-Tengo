import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';

const writeBase = process.env.MD04_WRITE_URL || 'http://md04-write:3000';
const readBase = process.env.MD04_READ_URL || 'http://md04-review:3000';
const sessionCookie = process.env.MD04_SESSION_COOKIE;
const origin = process.env.MD04_ORIGIN || 'https://localhost:3443';
const dbHost = process.env.MD04_DB_HOST || 'md04-mysql';
const dbName = process.env.MD04_DB_NAME || 'md04_test';
const dbPassword = process.env.MD04_DB_PASSWORD;

assert.ok(sessionCookie, 'Session cookie required');
assert.ok(dbPassword && !dbHost.includes('master'), 'Isolated DB required');

let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const res = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      origin: reqOrigin,
      ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(res.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${res.status}`);
  checks++;
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth gates
for (const ep of ['admin/project-workspace', 'admin/project-workspace/overview']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/project-workspace', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'X' } });
await req('admin/project-workspace', 503, { mode: 'review', method: 'POST', data: { title: 'X' } });

// 2. Seed public project, draft, and MD-03 task with tracked time in isolated DB
const pool = mysql.createPool({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: dbName, dateStrings: true });
const [pubRes] = await pool.execute(
  "INSERT INTO projects (title, description, poster, gallery, technologies, github_url, live_url, category, is_featured, `order`, created_at, updated_at) VALUES ('Public App', 'Public desc', 'https://cdn.shivpatel.in/cover.webp', '[\"https://cdn.shivpatel.in/g1.webp\"]', '[\"Next.js\"]', 'https://github.com/shivpatel/public-app', 'https://app.shivpatel.in', 'web', 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())"
);
const pubId = String(pubRes.insertId);
await pool.execute(
  "INSERT INTO project_automation_drafts (repository, revision, project_id, payload, provenance, status, created_at, updated_at) VALUES ('shivpatel/public-app', ?, ?, '{\"title\":\"Public App\"}', '{\"cover_status\":\"generated\"}', 'pending', UTC_TIMESTAMP(), UTC_TIMESTAMP())",
  ['a'.repeat(64), pubId]
);
const [taskRes] = await pool.execute(
  "INSERT INTO next_workspace_tasks (owner_id, title, description, status, priority, estimated_minutes, created_at, updated_at) VALUES (1, 'Build milestone module', '', 'done', 'high', 60, UTC_TIMESTAMP(), UTC_TIMESTAMP())"
);
const taskId = String(taskRes.insertId);
await pool.execute(
  "INSERT INTO next_task_time_entries (owner_id, task_id, entry_type, notes, started_at, ended_at, duration_seconds, is_running, active_timer_lock, created_at, updated_at) VALUES (1, ?, 'manual', 'Coding', UTC_TIMESTAMP(), UTC_TIMESTAMP(), 1800, 0, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
  [taskId]
);
checks += 4;

// 3. Create linked workspace + standalone private workspace
const wsPub = (await req('admin/project-workspace', 201, {
  method: 'POST',
  data: {
    project_id: pubId,
    title: 'Public App v2 Workspace',
    description: 'Internal roadmap',
    goals: 'Improve LCP < 1.2s',
    category: 'web',
    priority: 'high',
    lifecycle_state: 'active',
    readiness_state: 'review_ready',
    repository_url: 'https://github.com/shivpatel/public-app',
    docs_markdown: '# Architecture\nSSR + Edge cache',
    resource_links: [{ label: 'Runbook', url: 'https://docs.shivpatel.in/runbook' }]
  }
})).body;
assert.ok(wsPub.id);

// Duplicate 1:1 link to same public project must 409
await req('admin/project-workspace', 409, {
  method: 'POST',
  data: { project_id: pubId, title: 'Duplicate link' }
});

// Standalone private workspace must never touch public /api/v1/projects
const wsPriv = (await req('admin/project-workspace', 201, {
  method: 'POST',
  data: {
    title: 'Secret Stealth Kernel <script>alert(1)</script>',
    lifecycle_state: 'on_hold',
    priority: 'normal'
  }
})).body;

// Transition private workspace lifecycle & verify public project row unchanged
await req(`admin/project-workspace/${wsPub.id}`, 200, {
  method: 'PATCH',
  data: { lifecycle_state: 'testing', version: 1 }
});
// Stale version conflict
await req(`admin/project-workspace/${wsPub.id}`, 409, {
  method: 'PATCH',
  data: { lifecycle_state: 'archived', version: 1 }
});

// Public /api/v1/projects contract unchanged and never exposes stealth/private workspace
const pubApi = (await req('v1/projects', 200, { auth: false })).body;
assert.equal(pubApi.length, 1);
assert.equal(pubApi[0].title, 'Public App');
assert.equal(pubApi[0].is_featured, true);

// 4. Phases, Milestones & MD-03 Task integration
const ph = (await req(`admin/project-workspace/${wsPub.id}/phases`, 201, {
  method: 'POST',
  data: { title: 'Phase 1 Core', status: 'in_progress' }
})).body;
const ms = (await req(`admin/project-workspace/${wsPub.id}/milestones`, 201, {
  method: 'POST',
  data: { phase_id: ph.id, title: 'v1 Beta Complete', acceptance_criteria: 'All checks pass', due_date: '2026-12-28', status: 'open' }
})).body;
await req(`admin/project-workspace/${wsPub.id}/milestones/${ms.id}`, 200, {
  method: 'PATCH',
  data: { status: 'achieved', version: 1 }
});
await req(`admin/project-workspace/${wsPub.id}/tasks`, 200, {
  method: 'POST',
  data: { task_id: taskId, phase_id: ph.id, milestone_id: ms.id }
});

// 5. Verify detail endpoint aggregates cover preservation, github draft, analytics, events
const detail = (await req(`admin/project-workspace/${wsPub.id}`, 200)).body;
assert.equal(detail.data.public_record.cover_preserved, true);
assert.equal(detail.github_drafts.length, 1);
assert.equal(detail.analytics.milestone_achieved, 1);
assert.equal(detail.analytics.task_completed, 1);
assert.equal(detail.analytics.tracked_seconds, 1800);
assert.ok(detail.events.some(e => e.event_type === 'lifecycle_changed'));
assert.ok(detail.events.some(e => e.event_type === 'task_linked'));

const ov = (await req('admin/project-workspace/overview', 200)).body;
assert.equal(ov.auto_publish_enabled, false);
assert.equal(ov.published_portfolio.total, 1);
assert.equal(ov.private_workspaces.total, 2);

await pool.end();
console.log(JSON.stringify({ status: 'PASS', checks, wsPub: wsPub.id, wsPriv: wsPriv.id }));
