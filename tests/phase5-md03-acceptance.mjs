import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';

const writeBase = process.env.MD03_WRITE_URL || 'http://md03-write:3000';
const readBase = process.env.MD03_READ_URL || 'http://md03-review:3000';
const sessionCookie = process.env.MD03_SESSION_COOKIE;
const origin = process.env.MD03_ORIGIN || 'https://localhost:3443';
const dbHost = process.env.MD03_DB_HOST || 'md03-mysql';
const dbName = process.env.MD03_DB_NAME || 'md03_test';
const dbPassword = process.env.MD03_DB_PASSWORD;

assert.ok(sessionCookie, 'Session cookie required');
assert.ok(dbPassword && !dbHost.includes('master'), 'Isolated DB required');

let checks = 0;

async function req(path, expectedStatus, { mode = 'write', auth = true, reqOrigin = origin, method = 'GET', data } = {}) {
  const base = mode === 'review' ? readBase : writeBase;
  const response = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      origin: reqOrigin,
      ...(auth ? { cookie: `shiv_admin=${sessionCookie}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(10000)
  });
  assert.equal(response.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${response.status}`);
  checks++;
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Unauthenticated rejection
for (const ep of [
  'admin/tasks-v2',
  'admin/tasks-v2/overview',
  'admin/tasks-v2/analytics',
  'admin/tasks-v2/link-targets',
  'admin/tasks-v2/reminders',
  'admin/tasks-v2/saved-filters'
]) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}

// 2. Cross-origin and read-only enforcement
for (const [ep, method, data] of [
  ['admin/tasks-v2', 'POST', { title: 'Cross origin test' }],
  ['admin/tasks-v2/saved-filters', 'POST', { name: 'Bad', filters: { status: 'todo' } }]
]) {
  await req(ep, 403, { reqOrigin: 'https://attacker.invalid', method, data });
  await req(ep, 503, { mode: 'review', method, data });
}

// 3. Seed one synthetic project and CRM lead in isolated DB for linking tests
const pool = mysql.createPool({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: dbName, dateStrings: true });
const [projRes] = await pool.execute(
  "INSERT INTO projects (title, description, category, is_featured, `order`, created_at, updated_at) VALUES ('MD03 Synthetic Project', 'Test project', 'Web', 0, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())"
);
const projectId = String(projRes.insertId);
const leadId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0003';
await pool.execute(
  "INSERT INTO next_crm_leads (id, title, stage, priority, currency, version, created_at, updated_at) VALUES (?, 'MD03 Synthetic Lead', 'qualified', 'high', 'INR', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
  [leadId]
);
checks += 2;

// 4. Create base blocking task A + dependent task B (with project & lead links)
const taskA = (await req('admin/tasks-v2', 201, {
  method: 'POST',
  data: {
    title: 'Blocking architecture spec <script>alert(1)</script>',
    category: 'Backend',
    tags: ['api', 'db'],
    priority: 'high',
    due_date: '2026-12-01',
    estimated_minutes: 60
  }
})).body;
assert.ok(taskA.id);

const taskB = (await req('admin/tasks-v2', 201, {
  method: 'POST',
  data: {
    title: 'Dependent UI wiring',
    project_id: projectId,
    lead_id: leadId,
    category: 'Frontend',
    status: 'in_progress',
    priority: 'normal',
    start_date: '2026-12-10',
    due_date: '2026-12-20',
    estimated_minutes: 120,
    recurrence_rule: { frequency: 'weekly', interval: 1 }
  }
})).body;
assert.ok(taskB.id);

// 5. Subtasks CRUD + optimistic version check
const sub1 = (await req(`admin/tasks-v2/${taskB.id}/subtasks`, 201, { method: 'POST', data: { title: 'Write CSS grid' } })).body;
await req(`admin/tasks-v2/${taskB.id}/subtasks/${sub1.id}`, 200, { method: 'PATCH', data: { is_completed: true, version: 1 } });
await req(`admin/tasks-v2/${taskB.id}/subtasks/${sub1.id}`, 409, { method: 'PATCH', data: { is_completed: false, version: 1 } });

// 6. Dependencies + Cycle detection + Blocked done protection
await req(`admin/tasks-v2/${taskB.id}/dependencies`, 201, { method: 'POST', data: { depends_on_task_id: taskA.id } });
await req(`admin/tasks-v2/${taskA.id}/dependencies`, 409, { method: 'POST', data: { depends_on_task_id: taskB.id } });
await req(`admin/tasks-v2/${taskB.id}`, 409, { method: 'PATCH', data: { status: 'done', version: 1 } });

// Mark Task A done, then Task B can move to done cleanly
await req(`admin/tasks-v2/${taskA.id}`, 200, { method: 'PATCH', data: { status: 'done', version: 1 } });
const doneRes = (await req(`admin/tasks-v2/${taskB.id}`, 200, { method: 'PATCH', data: { status: 'done', version: 1 } })).body;
assert.equal(doneRes.version, 2);

// Optimistic conflict on stale version
await req(`admin/tasks-v2/${taskB.id}`, 409, { method: 'PUT', data: { title: 'Stale write', version: 1 } });

// 7. Time tracking: prevent overlapping active timers, stop timer, add manual entry
const timer1 = (await req(`admin/tasks-v2/${taskB.id}/timers/start`, 201, { method: 'POST', data: { notes: 'Active block' } })).body;
await req(`admin/tasks-v2/${taskA.id}/timers/start`, 409, { method: 'POST', data: { notes: 'Overlap attempt' } });
await req(`admin/tasks-v2/${taskB.id}/timers/${timer1.id}/stop`, 200, { method: 'POST', data: {} });
await req(`admin/tasks-v2/${taskB.id}/time-entries`, 201, { method: 'POST', data: { duration_minutes: 45, notes: 'Manual QA' } });

// 8. Recurrence occurrence generation & duplicate guard
const rec1 = (await req(`admin/tasks-v2/${taskB.id}/generate-occurrence`, 200, { method: 'POST', data: {} })).body;
assert.equal(rec1.duplicate, false);
assert.equal(rec1.due_date, '2026-12-27');
const recDup = (await req(`admin/tasks-v2/${taskB.id}/generate-occurrence`, 200, { method: 'POST', data: { due_date: '2026-12-27' } })).body;
assert.equal(recDup.duplicate, true);
assert.equal(recDup.id, rec1.id);

// 9. Reminders dry-run notice + Overview + Analytics + Saved filters + SQLi safe search
const taskOverdue = (await req('admin/tasks-v2', 201, {
  method: 'POST',
  data: { title: 'Overdue follow-up', status: 'on_hold', priority: 'high', due_date: '2025-01-10' }
})).body;
const remLog = (await req(`admin/tasks-v2/${taskOverdue.id}/reminder-notice`, 200, { method: 'POST', data: {} })).body;
assert.equal(remLog.dry_run, true);
assert.equal(remLog.real_delivery_enabled, false);

const remSummary = (await req('admin/tasks-v2/reminders', 200)).body;
assert.equal(remSummary.auto_scheduler_enabled, false);
assert.ok(remSummary.overdue.some(t => t.id === taskOverdue.id));

const ov = (await req('admin/tasks-v2/overview', 200)).body;
assert.ok(ov.total >= 4);
assert.ok(ov.completed >= 2);
assert.ok(ov.on_hold >= 1);
assert.ok(ov.overdue >= 1);

const an = (await req('admin/tasks-v2/analytics?days=30', 200)).body;
assert.ok(an.time_summary.total_tracked_seconds >= 2700);
assert.ok(an.top_tracked_tasks.some(t => t.id === taskB.id));

const sf = (await req('admin/tasks-v2/saved-filters', 201, {
  method: 'POST',
  data: { name: 'On hold & High', filters: { status: 'on_hold', priority: 'high' } }
})).body;
const filtered = (await req('admin/tasks-v2?status=on_hold&priority=high&search=%27%20OR%201%3D1', 200)).body;
assert.equal(filtered.count, 0);
await req(`admin/tasks-v2/saved-filters/${sf.id}`, 200, { method: 'DELETE' });

// 10. Verify EXPLAIN uses owner_id/due index on next_workspace_tasks
const [explain] = await pool.execute("EXPLAIN SELECT id, title FROM next_workspace_tasks WHERE owner_id = 1 AND status = 'on_hold' ORDER BY due_date");
assert.ok(explain.length > 0 && explain[0].key, 'Expected index usage on next_workspace_tasks');
checks++;

await pool.end();
console.log(JSON.stringify({ status: 'PASS', checks, projectId, leadId, taskA: taskA.id, taskB: taskB.id, recurrenceChild: rec1.id }));
