import { z } from 'zod';
import { HttpError, query } from './db.mjs';
import { buildCsv } from './crm-csv.mjs';

export const businessLifecycles = ['ideation', 'validating', 'active', 'scaling', 'paused', 'archived'];
export const offeringKinds = ['service', 'product'];
export const offeringStatuses = ['concept', 'building', 'ready', 'launched', 'retired'];
export const ledgerTypes = ['revenue', 'expense'];
export const ledgerStatuses = ['paid', 'pending', 'invoiced', 'refunded', 'recurring'];
export const recurrenceIntervals = ['none', 'monthly', 'quarterly', 'annual'];
export const businessGoalTypes = ['revenue', 'milestone', 'customer', 'operational'];
export const businessGoalStatuses = ['planned', 'in_progress', 'achieved', 'blocked'];
export const businessLinkTypes = ['crm_lead', 'contact', 'project_workspace', 'task', 'idea'];

export const validBizId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const validCurrencies = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD']
);

const currencySchema = z.string().trim().toUpperCase().refine(
  c => validCurrencies.has(c),
  'Unsupported ISO 4217 currency code.'
);

const moneySchema = z.union([z.number(), z.string()]).transform((val, ctx) => {
  const s = String(val).trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) {
    ctx.addIssue({ code: 'custom', message: 'Amount must be a non-negative decimal with up to 2 decimal places.' });
    return z.NEVER;
  }
  const [w, f = ''] = s.split('.');
  return `${w}.${f.padEnd(2, '0')}`;
});

const optionalHttpUrl = z.string().trim().max(512).refine(
  val => val === '' || /^https?:\/\/[^\s]+$/i.test(val),
  'Only http:// or https:// URLs are allowed.'
);

export const startupPlanSchema = z.object({
  market_research: z.string().trim().max(10000).default(''),
  competitor_notes: z.string().trim().max(10000).default(''),
  monetization_model: z.string().trim().max(5000).default(''),
  pricing_model: z.string().trim().max(5000).default(''),
  milestones_summary: z.string().trim().max(5000).default('')
}).strict();

export const businessCreateSchema = z.object({
  name: z.string().trim().min(1).max(180),
  description: z.string().trim().max(10000).default(''),
  industry: z.string().trim().max(120).default(''),
  lifecycle: z.enum(businessLifecycles).default('ideation'),
  website_url: optionalHttpUrl.default(''),
  goals_summary: z.string().trim().max(10000).default(''),
  startup_plan: startupPlanSchema.optional(),
  internal_notes: z.string().trim().max(10000).default('')
}).strict();

export const businessUpdateSchema = z.object({
  name: z.string().trim().min(1).max(180).optional(),
  description: z.string().trim().max(10000).optional(),
  industry: z.string().trim().max(120).optional(),
  lifecycle: z.enum(businessLifecycles).optional(),
  website_url: optionalHttpUrl.optional(),
  goals_summary: z.string().trim().max(10000).optional(),
  startup_plan: startupPlanSchema.optional(),
  internal_notes: z.string().trim().max(10000).optional(),
  version: z.number().int().positive()
}).strict();

export const offeringCreateSchema = z.object({
  kind: z.enum(offeringKinds).default('service'),
  name: z.string().trim().min(1).max(180),
  description: z.string().trim().max(2000).default(''),
  estimated_price: z.union([moneySchema, z.null()]).optional().default(null),
  currency: currencySchema.default('INR'),
  dev_status: z.enum(offeringStatuses).default('concept')
}).strict();

export const ledgerCreateSchema = z.object({
  entry_type: z.enum(ledgerTypes),
  title: z.string().trim().min(1).max(255),
  category: z.string().trim().max(100).default(''),
  amount: moneySchema,
  currency: currencySchema.default('INR'),
  payment_status: z.enum(ledgerStatuses).default('paid'),
  is_recurring: z.boolean().default(false),
  recurrence_interval: z.enum(recurrenceIntervals).default('none'),
  entry_date: z.iso.date(),
  reference: z.string().trim().max(255).default(''),
  notes: z.string().trim().max(1000).default('')
}).strict();

export const businessGoalCreateSchema = z.object({
  goal_type: z.enum(businessGoalTypes).default('milestone'),
  title: z.string().trim().min(1).max(255),
  target_value: z.string().trim().max(120).default(''),
  current_value: z.string().trim().max(120).default(''),
  target_date: z.iso.date().nullable().default(null),
  status: z.enum(businessGoalStatuses).default('planned'),
  notes: z.string().trim().max(1000).default('')
}).strict();

export const businessGoalUpdateSchema = z.object({
  status: z.enum(businessGoalStatuses).optional(),
  current_value: z.string().trim().max(120).optional(),
  version: z.number().int().positive()
}).strict();

export const businessLinkSchema = z.object({
  target_type: z.enum(businessLinkTypes),
  target_id: z.string().trim().min(1).max(64),
  relation_label: z.string().trim().min(1).max(80).default('related')
}).strict();

function toCents(amount) {
  const s = String(amount ?? '0').trim();
  const neg = s.startsWith('-');
  const abs = neg ? s.slice(1) : s;
  const [w, f = ''] = abs.split('.');
  const cents = BigInt(w || '0') * 100n + BigInt((f + '00').slice(0, 2));
  return neg ? -cents : cents;
}

export function formatCents(cents) {
  const n = cents < 0n;
  const abs = n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${n ? '-' : ''}${whole}.${frac}`;
}

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

function isoDate(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function formatBusiness(row) {
  return {
    id: String(row.id),
    name: row.name,
    description: row.description,
    industry: row.industry,
    lifecycle: row.lifecycle,
    website_url: row.website_url,
    goals_summary: row.goals_summary,
    startup_plan: startupPlanSchema.parse(parseJson(row.startup_plan, {})),
    internal_notes: row.internal_notes,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function ensureBusinessOwned(owner, businessId, run = query) {
  if (!validBizId(String(businessId))) throw new HttpError(404, 'Business workspace not found.');
  const rows = await run('SELECT * FROM next_businesses WHERE id=? AND owner_id=?', [businessId, owner]);
  if (!rows.length) throw new HttpError(404, 'Business workspace not found.');
  return rows[0];
}

export function computeFinancialSummary(ledgerRows, leadEstimateRows = []) {
  const byCurrency = new Map();
  function bucket(cur) {
    const code = String(cur || 'INR').toUpperCase();
    if (!byCurrency.has(code)) {
      byCurrency.set(code, {
        collected_revenue_cents: 0n,
        pending_revenue_cents: 0n,
        expense_cents: 0n,
        pipeline_estimate_cents: 0n
      });
    }
    return byCurrency.get(code);
  }

  for (const row of ledgerRows) {
    const b = bucket(row.currency);
    const cents = toCents(row.amount);
    if (row.entry_type === 'revenue') {
      if (row.payment_status === 'paid') b.collected_revenue_cents += cents;
      else if (row.payment_status === 'pending' || row.payment_status === 'invoiced') b.pending_revenue_cents += cents;
      else if (row.payment_status === 'refunded') b.collected_revenue_cents -= cents;
    } else if (row.entry_type === 'expense') {
      b.expense_cents += cents;
    }
  }

  for (const lead of leadEstimateRows) {
    if (lead.stage === 'lost' || lead.estimated_value === null || lead.estimated_value === undefined) continue;
    const b = bucket(lead.currency);
    b.pipeline_estimate_cents += toCents(lead.estimated_value);
  }

  const currencies = {};
  for (const [code, b] of byCurrency.entries()) {
    currencies[code] = {
      collected_revenue: formatCents(b.collected_revenue_cents),
      pending_revenue: formatCents(b.pending_revenue_cents),
      expenses: formatCents(b.expense_cents),
      net_actual: formatCents(b.collected_revenue_cents - b.expense_cents),
      pipeline_estimate_unverified: formatCents(b.pipeline_estimate_cents)
    };
  }

  return {
    currencies,
    pipeline_estimates_excluded_from_revenue: true
  };
}

export async function getBusinessOverview(owner, url = new URL('http://local/'), run = query) {
  const dateFrom = (url.searchParams?.get('date_from') || '').trim();
  const dateTo = (url.searchParams?.get('date_to') || '').trim();
  const ledgerWhere = ['owner_id = ?'];
  const ledgerParams = [owner];
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) { ledgerWhere.push('entry_date >= ?'); ledgerParams.push(dateFrom); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) { ledgerWhere.push('entry_date <= ?'); ledgerParams.push(dateTo); }

  const [bizRows, ledgerRows, links, leads, activeProjects] = await Promise.all([
    run('SELECT * FROM next_businesses WHERE owner_id=? ORDER BY updated_at DESC', [owner]),
    run(`SELECT entry_type, amount, currency, payment_status, entry_date FROM next_business_ledger WHERE ${ledgerWhere.join(' AND ')}`, ledgerParams),
    run('SELECT target_type, target_id FROM next_business_links WHERE owner_id=?', [owner]),
    run('SELECT id, stage, estimated_value, currency FROM next_crm_leads').catch(() => []),
    run("SELECT COUNT(*) AS c FROM next_project_workspaces WHERE owner_id=? AND lifecycle_state IN ('planning','active','testing')", [owner]).catch(() => [{ c: 0 }])
  ]);

  const linkedLeadIds = new Set(links.filter(l => l.target_type === 'crm_lead').map(l => String(l.target_id)));
  const linkedLeads = leads.filter(l => linkedLeadIds.has(String(l.id)));
  const financials = computeFinancialSummary(ledgerRows, linkedLeads);

  return {
    metrics: {
      total_businesses: bizRows.length,
      active_businesses: bizRows.filter(b => ['active', 'scaling'].includes(b.lifecycle)).length,
      active_projects: Number(activeProjects?.[0]?.c || 0),
      linked_clients: links.filter(l => l.target_type === 'contact').length,
      linked_opportunities: links.filter(l => ['crm_lead', 'idea'].includes(l.target_type)).length,
      ledger_entries: ledgerRows.length
    },
    financials,
    recent: bizRows.slice(0, 6).map(formatBusiness)
  };
}

export async function listBusinesses(owner, url, run = query) {
  const search = (url.searchParams.get('search') || '').trim().slice(0, 160);
  const lifecycle = (url.searchParams.get('lifecycle') || '').trim();
  const where = ['owner_id = ?'];
  const params = [owner];
  if (lifecycle && lifecycle !== 'all') {
    if (!businessLifecycles.includes(lifecycle)) throw new HttpError(400, 'Invalid lifecycle filter.');
    where.push('lifecycle = ?');
    params.push(lifecycle);
  }
  if (search) {
    const pat = `%${search}%`;
    where.push('(name LIKE ? OR description LIKE ? OR industry LIKE ?)');
    params.push(pat, pat, pat);
  }
  const rows = await run(`SELECT * FROM next_businesses WHERE ${where.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT 100`, params);
  return { data: rows.map(formatBusiness), count: rows.length };
}

export async function getBusinessDetail(owner, businessId, run = query) {
  const row = await ensureBusinessOwned(owner, businessId, run);
  const [offerings, ledger, goals, links, leads, contacts, workspaces, tasks, ideas] = await Promise.all([
    run('SELECT * FROM next_business_offerings WHERE owner_id=? AND business_id=? ORDER BY id DESC', [owner, businessId]),
    run('SELECT * FROM next_business_ledger WHERE owner_id=? AND business_id=? ORDER BY entry_date DESC, id DESC LIMIT 100', [owner, businessId]),
    run('SELECT * FROM next_business_goals WHERE owner_id=? AND business_id=? ORDER BY id DESC', [owner, businessId]),
    run('SELECT * FROM next_business_links WHERE owner_id=? AND business_id=? ORDER BY id DESC', [owner, businessId]),
    run('SELECT id, title, stage, estimated_value, currency FROM next_crm_leads ORDER BY updated_at DESC LIMIT 40').catch(() => []),
    run('SELECT id, name, email FROM contacts ORDER BY id DESC LIMIT 40').catch(() => []),
    run('SELECT id, title, lifecycle_state FROM next_project_workspaces WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => []),
    run('SELECT id, title, status FROM next_workspace_tasks WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => []),
    run('SELECT id, title, stage FROM next_ideas WHERE owner_id=? ORDER BY updated_at DESC LIMIT 40', [owner]).catch(() => [])
  ]);

  const linkedLeadIds = new Set(links.filter(l => l.target_type === 'crm_lead').map(l => String(l.target_id)));
  const linkedLeads = leads.filter(l => linkedLeadIds.has(String(l.id)));

  return {
    business: formatBusiness(row),
    offerings: offerings.map(o => ({ ...o, id: String(o.id), version: Number(o.version) })),
    ledger: ledger.map(l => ({ ...l, id: String(l.id), is_recurring: Boolean(l.is_recurring), entry_date: isoDate(l.entry_date) })),
    goals: goals.map(g => ({ ...g, id: String(g.id), target_date: isoDate(g.target_date), version: Number(g.version) })),
    links: links.map(l => ({ ...l, id: String(l.id) })),
    financials: computeFinancialSummary(ledger, linkedLeads),
    available_targets: {
      crm_leads: leads.map(l => ({ id: String(l.id), title: `${l.title} (${l.stage})`, estimated_value: l.estimated_value, currency: l.currency })),
      contacts: contacts.map(c => ({ id: String(c.id), title: `${c.name} (${c.email || 'no email'})` })),
      project_workspaces: workspaces.map(w => ({ id: String(w.id), title: w.title })),
      tasks: tasks.map(t => ({ id: String(t.id), title: t.title })),
      ideas: ideas.map(i => ({ id: String(i.id), title: i.title }))
    }
  };
}

export async function createBusiness(owner, rawInput, run = query) {
  const input = businessCreateSchema.parse(rawInput);
  const startupPlan = startupPlanSchema.parse(input.startup_plan || {});
  const res = await run(`
    INSERT INTO next_businesses (
      owner_id, name, description, industry, lifecycle, website_url, goals_summary, startup_plan, internal_notes, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, [owner, input.name, input.description, input.industry, input.lifecycle, input.website_url, input.goals_summary, JSON.stringify(startupPlan), input.internal_notes]);
  const [row] = await run('SELECT * FROM next_businesses WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { business: formatBusiness(row) };
}

export async function updateBusiness(owner, businessId, rawInput, run = query) {
  const input = businessUpdateSchema.parse(rawInput);
  const current = await ensureBusinessOwned(owner, businessId, run);
  if (Number(current.version) !== input.version) {
    throw new HttpError(409, 'Version conflict on business workspace.');
  }
  const nextPlan = input.startup_plan !== undefined ? startupPlanSchema.parse(input.startup_plan) : parseJson(current.startup_plan, {});
  await run(`
    UPDATE next_businesses SET
      name = ?, description = ?, industry = ?, lifecycle = ?, website_url = ?,
      goals_summary = ?, startup_plan = ?, internal_notes = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND owner_id = ? AND version = ?
  `, [
    input.name ?? current.name,
    input.description ?? current.description,
    input.industry ?? current.industry,
    input.lifecycle ?? current.lifecycle,
    input.website_url ?? current.website_url,
    input.goals_summary ?? current.goals_summary,
    JSON.stringify(nextPlan),
    input.internal_notes ?? current.internal_notes,
    businessId, owner, input.version
  ]);
  const [row] = await run('SELECT * FROM next_businesses WHERE id=? AND owner_id=?', [businessId, owner]);
  return { business: formatBusiness(row) };
}

export async function addBusinessOffering(owner, businessId, rawInput, run = query) {
  await ensureBusinessOwned(owner, businessId, run);
  const input = offeringCreateSchema.parse(rawInput);
  const res = await run(`
    INSERT INTO next_business_offerings (owner_id, business_id, kind, name, description, estimated_price, currency, dev_status, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, [owner, businessId, input.kind, input.name, input.description, input.estimated_price, input.currency, input.dev_status]);
  const [row] = await run('SELECT * FROM next_business_offerings WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { offering: { ...row, id: String(row.id) } };
}

export async function addBusinessLedgerEntry(owner, businessId, rawInput, run = query) {
  await ensureBusinessOwned(owner, businessId, run);
  const input = ledgerCreateSchema.parse(rawInput);
  const res = await run(`
    INSERT INTO next_business_ledger (
      owner_id, business_id, entry_type, title, category, amount, currency,
      payment_status, is_recurring, recurrence_interval, entry_date, reference, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `, [
    owner, businessId, input.entry_type, input.title, input.category, input.amount, input.currency,
    input.payment_status, input.is_recurring ? 1 : 0, input.recurrence_interval, input.entry_date, input.reference, input.notes
  ]);
  const [row] = await run('SELECT * FROM next_business_ledger WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { entry: { ...row, id: String(row.id), entry_date: isoDate(row.entry_date) } };
}

export async function addBusinessGoal(owner, businessId, rawInput, run = query) {
  await ensureBusinessOwned(owner, businessId, run);
  const input = businessGoalCreateSchema.parse(rawInput);
  const res = await run(`
    INSERT INTO next_business_goals (owner_id, business_id, goal_type, title, target_value, current_value, target_date, status, notes, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, [owner, businessId, input.goal_type, input.title, input.target_value, input.current_value, input.target_date, input.status, input.notes]);
  const [row] = await run('SELECT * FROM next_business_goals WHERE id=? AND owner_id=?', [res.insertId, owner]);
  return { goal: { ...row, id: String(row.id), target_date: isoDate(row.target_date), version: Number(row.version) } };
}

export async function updateBusinessGoal(owner, businessId, goalId, rawInput, run = query) {
  await ensureBusinessOwned(owner, businessId, run);
  if (!validBizId(String(goalId))) throw new HttpError(404, 'Business goal not found.');
  const input = businessGoalUpdateSchema.parse(rawInput);
  const rows = await run('SELECT * FROM next_business_goals WHERE id=? AND business_id=? AND owner_id=?', [goalId, businessId, owner]);
  if (!rows.length) throw new HttpError(404, 'Business goal not found.');
  const cur = rows[0];
  if (Number(cur.version) !== input.version) throw new HttpError(409, 'Version conflict.');
  await run(`
    UPDATE next_business_goals SET status=?, current_value=?, version=version+1, updated_at=UTC_TIMESTAMP()
    WHERE id=? AND business_id=? AND owner_id=? AND version=?
  `, [input.status ?? cur.status, input.current_value ?? cur.current_value, goalId, businessId, owner, input.version]);
  const [row] = await run('SELECT * FROM next_business_goals WHERE id=? AND owner_id=?', [goalId, owner]);
  return { goal: { ...row, id: String(row.id), version: Number(row.version) } };
}

export async function addBusinessLink(owner, businessId, rawInput, run = query) {
  await ensureBusinessOwned(owner, businessId, run);
  const input = businessLinkSchema.parse(rawInput);
  if (input.target_type === 'crm_lead') {
    const r = await run('SELECT id FROM next_crm_leads WHERE id=?', [input.target_id]);
    if (!r.length) throw new HttpError(404, 'Referenced CRM lead not found.');
  } else if (input.target_type === 'contact') {
    if (!validBizId(input.target_id)) throw new HttpError(400, 'Invalid contact id.');
    const r = await run('SELECT id FROM contacts WHERE id=?', [input.target_id]);
    if (!r.length) throw new HttpError(404, 'Referenced contact not found.');
  } else if (input.target_type === 'project_workspace') {
    const r = await run('SELECT id FROM next_project_workspaces WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced project workspace not found.');
  } else if (input.target_type === 'task') {
    const r = await run('SELECT id FROM next_workspace_tasks WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced task not found.');
  } else if (input.target_type === 'idea') {
    const r = await run('SELECT id FROM next_ideas WHERE id=? AND owner_id=?', [input.target_id, owner]);
    if (!r.length) throw new HttpError(404, 'Referenced idea not found.');
  }

  await run(`
    INSERT INTO next_business_links (owner_id, business_id, target_type, target_id, relation_label, created_at)
    VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE relation_label = VALUES(relation_label)
  `, [owner, businessId, input.target_type, input.target_id, input.relation_label]);
  const links = await run('SELECT * FROM next_business_links WHERE owner_id=? AND business_id=? ORDER BY id DESC', [owner, businessId]);
  return { links: links.map(l => ({ ...l, id: String(l.id) })) };
}

export async function exportBusinessLedgerCsv(owner, run = query) {
  const rows = await run(`
    SELECT l.id, b.name AS business_name, l.entry_type, l.title, l.category, l.amount, l.currency, l.payment_status, l.entry_date, l.reference
    FROM next_business_ledger l
    JOIN next_businesses b ON b.id = l.business_id AND b.owner_id = l.owner_id
    WHERE l.owner_id = ?
    ORDER BY l.entry_date DESC, l.id DESC
    LIMIT 1000
  `, [owner]);

  const headers = ['id', 'business_name', 'entry_type', 'title', 'category', 'amount', 'currency', 'payment_status', 'entry_date', 'reference'];
  const csv = buildCsv(headers, rows.map(r => ({
    ...r,
    id: String(r.id),
    entry_date: isoDate(r.entry_date) || ''
  })));
  return { csv, row_count: rows.length };
}
