import assert from 'node:assert/strict';

const writeBase = process.env.P3_WRITE_URL || 'http://p3-write:3000';
const readBase = process.env.P3_READ_URL || 'http://p3-review:3000';
const sessionCookie = process.env.P3_SESSION_COOKIE;
const origin = process.env.P3_ORIGIN || 'https://localhost:3443';

assert.ok(sessionCookie, 'Session cookie required');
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
    text,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Cross-module auth, origin & read-only verification
for (const ep of ['admin/tasks-v2', 'admin/project-workspace', 'admin/experience-workspace', 'admin/sales-leads']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
for (const [ep, data] of [
  ['admin/tasks-v2', { title: 'Blocked' }],
  ['admin/project-workspace', { title: 'Blocked' }],
  ['admin/experience-workspace', { title: 'Blocked', company: 'X', start_date: '2026-01-01', description: 'X' }]
]) {
  await req(ep, 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data });
  await req(ep, 503, { mode: 'review', method: 'POST', data });
}

// 2. End-to-end MD-02 CRM Lead -> MD-04 Private Project -> MD-03 Task + Timer + Subtask -> MD-04 Analytics Rollup
const lead = (await req('admin/sales-leads', 201, {
  method: 'POST',
  data: { title: 'Enterprise Architecture Retainer', stage: 'qualified', priority: 'high', currency: 'INR', estimated_value: '250000.00' }
})).body;

const ws = (await req('admin/project-workspace', 201, {
  method: 'POST',
  data: {
    title: 'Integrated Part3 Platform',
    lifecycle_state: 'active',
    priority: 'high',
    goals: 'End-to-end delivery',
    docs_markdown: '# Combined Architecture'
  }
})).body;

const ph = (await req(`admin/project-workspace/${ws.id}/phases`, 201, { method: 'POST', data: { title: 'Phase 1 Integration', status: 'in_progress' } })).body;
const ms = (await req(`admin/project-workspace/${ws.id}/milestones`, 201, { method: 'POST', data: { phase_id: ph.id, title: 'Integration Signoff', due_date: '2026-12-30' } })).body;

const task = (await req('admin/tasks-v2', 201, {
  method: 'POST',
  data: {
    title: 'Connect MD-03 task to MD-04 milestone & MD-02 lead',
    lead_id: lead.id,
    priority: 'high',
    status: 'in_progress',
    estimated_minutes: 60
  }
})).body;

await req(`admin/tasks-v2/${task.id}/subtasks`, 201, { method: 'POST', data: { title: 'Verify cross-module join' } });
await req(`admin/tasks-v2/${task.id}/time-entries`, 201, { method: 'POST', data: { duration_minutes: 25, notes: 'Cross-module QA' } });
await req(`admin/project-workspace/${ws.id}/tasks`, 200, { method: 'POST', data: { task_id: task.id, phase_id: ph.id, milestone_id: ms.id } });
await req(`admin/tasks-v2/${task.id}`, 200, { method: 'PATCH', data: { status: 'done', version: 1 } });

const wsDetail = (await req(`admin/project-workspace/${ws.id}`, 200)).body;
assert.equal(wsDetail.analytics.task_completed, 1);
assert.equal(wsDetail.analytics.tracked_seconds, 1500);
assert.equal(wsDetail.tasks[0].phase_id, ph.id);
assert.equal(wsDetail.tasks[0].milestone_id, ms.id);

// 3. MD-05 Experience + Public API isolation verification
const exp = (await req('admin/experience-workspace', 201, {
  method: 'POST',
  data: {
    title: 'Principal Integration Architect',
    company: 'SHIV Systems',
    employment_type: 'full_time',
    start_date: '2025-01-01',
    is_current: true,
    description: 'Combined delivery lead',
    technologies: ['Next.js', 'MySQL'],
    measurable_achievements: [{ metric: '3 modules integrated', outcome: 'Zero regressions', impact_area: 'Architecture' }],
    supporting_references: [{ name: 'Confidential Ref', role: 'CEO', relationship: 'Sponsor', contact_note: 'Private' }],
    portfolio_visibility: 'preview_ready'
  }
})).body;

const pubProjects = (await req('v1/projects', 200, { auth: false })).body;
assert.equal(pubProjects.length, 0, 'Standalone private MD-04 workspace must never appear in public projects');

const pubExp = (await req('v1/experience', 200, { auth: false })).body;
assert.equal(pubExp.length, 1);
assert.ok(!pubExp[0].supporting_references, 'Private references must stay private');

const ovTasks = (await req('admin/tasks-v2/overview', 200)).body;
const ovProjects = (await req('admin/project-workspace/overview', 200)).body;
const ovExp = (await req('admin/experience-workspace/overview', 200)).body;
assert.equal(ovTasks.completed, 1);
assert.equal(ovProjects.private_workspaces.total, 1);
assert.equal(ovExp.summary.total_entries, 1);

console.log(JSON.stringify({ status: 'PASS', checks, leadId: lead.id, wsId: ws.id, taskId: task.id, expId: exp.id }));
