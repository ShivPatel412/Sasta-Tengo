import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';

const writeBase = process.env.P8_WRITE_URL || 'http://p8-write:3000';
const readBase = process.env.P8_READ_URL || 'http://p8-review:3000';
const sessionCookie = process.env.P8_SESSION_COOKIE;
const origin = process.env.P8_ORIGIN || 'https://localhost:3443';
const dbHost = process.env.P8_DB_HOST || 'p8-mysql';
const dbName = process.env.P8_DB_NAME || 'p8_test';
const dbPassword = process.env.P8_DB_PASSWORD;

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
  const text = await res.text();
  assert.equal(res.status, expectedStatus, `${method} ${path} expected ${expectedStatus}, got ${res.status}: ${text}`);
  checks++;
  return {
    status: res.status,
    headers: res.headers,
    text,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null
  };
}

// 1. Auth, origin & read-only gates
for (const ep of ['admin/business', 'admin/business/overview', 'admin/business/export', 'admin/roadmap', 'admin/roadmap/overview']) {
  const r = await req(ep, 401, { auth: false });
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  checks++;
}
await req('admin/business', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { name: 'Bad' } });
await req('admin/roadmap', 403, { reqOrigin: 'https://evil.invalid', method: 'POST', data: { title: 'Bad' } });
await req('admin/business', 503, { mode: 'review', method: 'POST', data: { name: 'ReadOnly' } });
await req('admin/roadmap', 503, { mode: 'review', method: 'POST', data: { title: 'ReadOnly' } });

// 2. Seed CRM Contact, CRM Lead, MD-03 Task, MD-04 Workspace, MD-08 Job, MD-10 Idea in isolated MySQL
const pool = mysql.createPool({ host: dbHost, port: 3306, user: 'root', password: dbPassword, database: dbName, dateStrings: true });
const [cRes] = await pool.execute("INSERT INTO contacts (name, email, subject, message, is_manual, created_at, updated_at) VALUES ('Acme Client', 'acme@example.com', 'Retainer', 'Seed client', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())");
const contactId = String(cRes.insertId);
const leadId = randomUUID();
await pool.execute(
  "INSERT INTO next_crm_leads (id, contact_id, title, category, stage, priority, estimated_value, currency, version, created_at, updated_at) VALUES (?, ?, 'Enterprise Platform Deal', 'SaaS', 'negotiation', 'high', 500000.00, 'INR', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
  [leadId, contactId]
);
const [tRes] = await pool.execute("INSERT INTO next_workspace_tasks (owner_id, title, description, status, priority, created_at, updated_at) VALUES (1, 'Deploy Telemetry Probe', '', 'in_progress', 'high', UTC_TIMESTAMP(), UTC_TIMESTAMP())");
const taskId = String(tRes.insertId);
const [jRes] = await pool.execute("INSERT INTO next_job_tracker_jobs (owner_id, company, role_title, description, company_notes, stage, created_at, updated_at) VALUES (1, 'DeepCompute', 'Principal Systems Engineer', '', '', 'interview', UTC_TIMESTAMP(), UTC_TIMESTAMP())");
const jobId = String(jRes.insertId);
await pool.end();

const ws = (await req('admin/project-workspace', 201, { method: 'POST', data: { title: 'SHIV Consulting Stack', lifecycle_state: 'active' } })).body;
const idea = (await req('admin/ideas', 201, { method: 'POST', data: { title: 'Automated Audit SaaS', stage: 'ready' } })).body.idea;

// 3. MD-13 Business Hub lifecycle, financial precision, links & CWE-1236 CSV export
const biz = (await req('admin/business', 201, {
  method: 'POST',
  data: {
    name: 'Shiv Systems Studio <script>alert(1)</script>',
    industry: 'Software Consulting',
    lifecycle: 'active',
    website_url: 'https://shivpatel.in',
    description: 'AI systems engineering and local infrastructure consulting'
  }
})).body.business;

await req(`admin/business/${biz.id}`, 409, { method: 'PUT', data: { version: 99, industry: 'Stale' } });
await req(`admin/business/${biz.id}`, 200, {
  method: 'PUT',
  data: {
    version: 1,
    startup_plan: {
      market_research: 'Local-first engineering teams',
      competitor_notes: 'Boutique consultancies',
      monetization_model: 'Retainers + fixed-scope audits',
      pricing_model: 'Tiered sprint packs',
      milestones_summary: '2 active enterprise retainers'
    }
  }
});

await req(`admin/business/${biz.id}/offerings`, 201, {
  method: 'POST',
  data: { kind: 'service', name: 'Architecture & Perf Audit', estimated_price: '120000.00', currency: 'INR', dev_status: 'launched' }
});

// Multi-currency ledger entries + CSV injection probe
await req(`admin/business/${biz.id}/ledger`, 201, {
  method: 'POST',
  data: { entry_type: 'revenue', title: '=CMD() Retainer Milestone', category: 'consulting', amount: '120000.50', currency: 'INR', payment_status: 'paid', entry_date: '2026-12-09', reference: 'INV-101' }
});
await req(`admin/business/${biz.id}/ledger`, 201, {
  method: 'POST',
  data: { entry_type: 'revenue', title: 'Invoiced Phase 2', category: 'consulting', amount: '25000.00', currency: 'INR', payment_status: 'invoiced', entry_date: '2026-12-09' }
});
await req(`admin/business/${biz.id}/ledger`, 201, {
  method: 'POST',
  data: { entry_type: 'expense', title: 'Workstation Hardware', category: 'infra', amount: '35000.25', currency: 'INR', payment_status: 'paid', entry_date: '2026-12-09' }
});
await req(`admin/business/${biz.id}/ledger`, 201, {
  method: 'POST',
  data: { entry_type: 'revenue', title: 'Advisory USD Call', category: 'advisory', amount: '1500.00', currency: 'USD', payment_status: 'paid', entry_date: '2026-12-09' }
});

const bizGoal = (await req(`admin/business/${biz.id}/goals`, 201, {
  method: 'POST',
  data: { goal_type: 'revenue', title: 'Q4 Collected Revenue Target', target_value: 'INR 300000', current_value: 'INR 120000', status: 'in_progress' }
})).body.goal;

// Link Business -> CRM Lead, CRM Contact, Project Workspace, Task & Idea
await req(`admin/business/${biz.id}/links`, 201, { method: 'POST', data: { target_type: 'crm_lead', target_id: leadId, relation_label: 'pipeline' } });
await req(`admin/business/${biz.id}/links`, 201, { method: 'POST', data: { target_type: 'contact', target_id: contactId, relation_label: 'client' } });
await req(`admin/business/${biz.id}/links`, 201, { method: 'POST', data: { target_type: 'project_workspace', target_id: ws.id, relation_label: 'delivery' } });
await req(`admin/business/${biz.id}/links`, 201, { method: 'POST', data: { target_type: 'task', target_id: taskId, relation_label: 'execution' } });
await req(`admin/business/${biz.id}/links`, 201, { method: 'POST', data: { target_type: 'idea', target_id: idea.id, relation_label: 'opportunity' } });

const bizOv = (await req('admin/business/overview', 200)).body;
assert.equal(bizOv.financials.pipeline_estimates_excluded_from_revenue, true);
assert.equal(bizOv.financials.currencies.INR.collected_revenue, '120000.50');
assert.equal(bizOv.financials.currencies.INR.pending_revenue, '25000.00');
assert.equal(bizOv.financials.currencies.INR.expenses, '35000.25');
assert.equal(bizOv.financials.currencies.INR.net_actual, '85000.25');
assert.equal(bizOv.financials.currencies.INR.pipeline_estimate_unverified, '500000.00');
assert.equal(bizOv.financials.currencies.USD.collected_revenue, '1500.00');

const csvRes = await req('admin/business/export?format=csv', 200);
assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
assert.match(csvRes.text, /'=CMD\(\)/);

// 4. MD-14 Personal Roadmap goals, milestones, learning, skills, habits, journal, reminders & integration
const goal = (await req('admin/roadmap', 201, {
  method: 'POST',
  data: {
    category: 'career',
    timeframe: 'quarterly',
    title: 'Master Local Systems & Consulting Scale',
    description: 'Integrate engineering delivery with systems milestones',
    remind_at: '2026-12-01',
    linked_task_id: taskId,
    linked_workspace_id: ws.id,
    linked_job_id: jobId,
    linked_business_goal_id: bizGoal.id
  }
})).body.goal;

const ms1 = (await req(`admin/roadmap/${goal.id}/milestones`, 201, { method: 'POST', data: { title: 'Ship SHIV OS Phase 5 Modules', is_completed: false } })).body.milestone;
const ms2 = (await req(`admin/roadmap/${goal.id}/milestones`, 201, { method: 'POST', data: { title: 'Publish Technical Case Studies', is_completed: false } })).body.milestone;
assert.ok(ms2.id);

const toggleRes = (await req(`admin/roadmap/${goal.id}/milestones/${ms1.id}`, 200, {
  method: 'PUT',
  data: { is_completed: true, version: 1 }
})).body;
assert.equal(toggleRes.goal_progress_percent, 50);

await req('admin/roadmap/learning', 201, {
  method: 'POST',
  data: { goal_id: goal.id, item_type: 'course', title: 'Distributed SQL & Query Tuning', status: 'in_progress', progress_percent: 60 }
});
await req('admin/roadmap/skills', 201, {
  method: 'POST',
  data: { skill_name: 'MySQL Performance Engineering', category: 'Databases', current_level: 6, target_level: 9, linked_workspace_id: ws.id }
});
const habit = (await req('admin/roadmap/habits', 201, {
  method: 'POST',
  data: { goal_id: goal.id, title: 'Daily 45m Deep Architecture Study', schedule_type: 'daily', target_per_week: 6 }
})).body.habit;
await req(`admin/roadmap/habits/${habit.id}/checkin`, 201, { method: 'POST', data: { completed_date: '2026-12-09', notes: 'Completed day 1' } });
// Duplicate day idempotent upsert
await req(`admin/roadmap/habits/${habit.id}/checkin`, 201, { method: 'POST', data: { completed_date: '2026-12-09', notes: 'Updated note' } });

await req('admin/roadmap/journal', 201, {
  method: 'POST',
  data: { goal_id: goal.id, entry_date: '2026-12-09', title: 'Weekly Retrospective', reflection: 'Milestone tracking connected smoothly with CRM and Business Hub.', mood_or_focus: 'energized' }
});

// Sync due goal reminders into existing next_system_notifications
const remSync = (await req('admin/roadmap/reminders-sync', 200, { method: 'POST', data: {} })).body;
assert.equal(remSync.notifications_recorded, 1);
assert.equal(remSync.external_delivery_disabled, true);
const remSync2 = (await req('admin/roadmap/reminders-sync', 200, { method: 'POST', data: {} })).body;
assert.equal(remSync2.notifications_recorded, 0, 'Idempotent notification queuing');

const rmOv = (await req('admin/roadmap/overview', 200)).body;
assert.equal(rmOv.metrics.avg_goal_progress_percent, 50);
assert.equal(rmOv.metrics.completed_milestones, 1);
assert.equal(rmOv.metrics.journal_entries, 1);

console.log(JSON.stringify({
  status: 'PASS',
  checks,
  businessId: biz.id,
  goalId: goal.id,
  goalProgress: rmOv.metrics.avg_goal_progress_percent,
  inrNetActual: bizOv.financials.currencies.INR.net_actual
}));
