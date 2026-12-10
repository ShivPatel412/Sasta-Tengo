import {jobHunterConfigured} from './job-hunter.mjs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';

export const jobTrackerStages = ['saved', 'preparing', 'applied', 'follow_up', 'interview', 'offer', 'rejected', 'withdrawn'];
export const remoteTypes = ['remote', 'hybrid', 'onsite', 'unspecified'];
export const draftKinds = ['cover_letter', 'application_answer', 'follow_up'];
export const interviewOutcomes = ['scheduled', 'passed', 'rejected', 'cancelled', 'pending_feedback'];

export const validId = id => typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id);

const safeHttpUrl = z.string().trim().max(2048).refine(
  v => v === '' || /^https?:\/\/[^\s]+$/i.test(v),
  'Only http:// or https:// URLs are allowed.'
);

const companyContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).default(''),
  note: z.string().trim().max(240).default('')
}).strict();

const companyLinkSchema = z.object({
  label: z.string().trim().min(1).max(80),
  url: z.string().trim().min(1).max(2048).refine(v => /^https?:\/\/[^\s]+$/i.test(v), 'Use an HTTP or HTTPS URL.')
}).strict();

export const jobCreateSchema = z.object({
  company: z.string().trim().min(1).max(255),
  role_title: z.string().trim().min(1).max(255),
  source_url: safeHttpUrl.default(''),
  location: z.string().trim().max(255).default(''),
  remote_type: z.enum(remoteTypes).default('unspecified'),
  salary_range: z.string().trim().max(120).default(''),
  application_deadline: z.iso.date().nullable().default(null),
  stage: z.enum(jobTrackerStages).default('saved'),
  required_skills: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  description: z.string().trim().max(15000).default(''),
  company_notes: z.string().trim().max(15000).default(''),
  company_contacts: z.array(companyContactSchema).max(20).default([]),
  company_links: z.array(companyLinkSchema).max(20).default([]),
  applied_at: z.iso.date().nullable().default(null),
  follow_up_at: z.iso.date().nullable().default(null)
}).strict();

export const jobUpdateSchema = jobCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

export const jobStageMoveSchema = z.object({
  stage: z.enum(jobTrackerStages),
  version: z.number().int().positive()
}).strict();

export const resumeCreateSchema = z.object({
  label: z.string().trim().min(1).max(160),
  version_tag: z.string().trim().min(1).max(48).default('v1'),
  target_role: z.string().trim().max(160).default(''),
  file_ref: z.string().trim().max(512).refine(v => !v.includes('..') && !/[\\\x00-\x1f]/.test(v), 'Invalid resume reference').default(''),
  skills: z.array(z.string().trim().min(1).max(40)).max(40).default([]),
  summary_notes: z.string().trim().max(10000).default(''),
  is_default: z.boolean().default(false)
}).strict();

export const draftCreateSchema = z.object({
  resume_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,19}$/)]).nullable().optional(),
  draft_kind: z.enum(draftKinds).default('cover_letter'),
  title: z.string().trim().min(1).max(255),
  content: z.string().trim().min(1).max(20000)
}).strict();

export const draftUpdateSchema = draftCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

export const interviewCreateSchema = z.object({
  round_name: z.string().trim().min(1).max(120),
  scheduled_at: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?Z?$/).nullable().default(null),
  prep_notes: z.string().trim().max(10000).default(''),
  outcome: z.enum(interviewOutcomes).default('scheduled'),
  outcome_notes: z.string().trim().max(5000).default('')
}).strict();

export const interviewUpdateSchema = interviewCreateSchema.partial().extend({
  version: z.number().int().positive()
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

function toMysqlDt(val) {
  if (!val) return null;
  const s = val.replace('T', ' ').replace(/Z$/, '');
  return s.length === 16 ? `${s}:00` : s.slice(0, 19);
}

function deterministicUuid(seed) {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Deterministic skills matcher (explicitly distinct from unavailable AI scores). */
export function computeDeterministicMatch(requiredSkills = [], resumeSkills = []) {
  const reqNorm = [...new Set((requiredSkills || []).map(s => String(s).trim()).filter(Boolean))];
  const haveSet = new Set((resumeSkills || []).map(s => String(s).trim().toLowerCase()).filter(Boolean));
  if (!reqNorm.length) {
    return {
      deterministic_score: null,
      matched_skills: [],
      missing_skills: [],
      method: 'deterministic_skill_overlap',
      ai_score: null,
      ai_status: 'Unavailable (no model configured)'
    };
  }
  const matched = [];
  const missing = [];
  for (const skill of reqNorm) {
    if (haveSet.has(skill.toLowerCase())) matched.push(skill);
    else missing.push(skill);
  }
  const pct = Math.round((matched.length / reqNorm.length) * 100);
  return {
    deterministic_score: pct,
    matched_skills: matched,
    missing_skills: missing,
    method: 'deterministic_skill_overlap',
    ai_score: null,
    ai_status: 'Unavailable (no model configured)'
  };
}

function formatJob(row, defaultSkills = []) {
  const requiredSkills = parseJson(row.required_skills, []);
  const match = computeDeterministicMatch(requiredSkills, defaultSkills);
  return {
    id: String(row.id),
    company: row.company,
    role_title: row.role_title,
    source_url: row.source_url || '',
    location: row.location || '',
    remote_type: row.remote_type,
    salary_range: row.salary_range || '',
    application_deadline: row.application_deadline ? String(row.application_deadline).slice(0, 10) : null,
    stage: row.stage,
    required_skills: Array.isArray(requiredSkills) ? requiredSkills : [],
    description: row.description || '',
    company_notes: row.company_notes || '',
    company_contacts: parseJson(row.company_contacts, []),
    company_links: parseJson(row.company_links, []),
    applied_at: row.applied_at ? String(row.applied_at).slice(0, 10) : null,
    follow_up_at: row.follow_up_at ? String(row.follow_up_at).slice(0, 10) : null,
    follow_up_notified_at: row.follow_up_notified_at || null,
    interview_count: Number(row.interview_count || 0),
    draft_count: Number(row.draft_count || 0),
    match,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export async function getJobsWorkspaceData(owner, url, run = query, env = process.env) {
  const pg = isPg(env);
  const sp = url.searchParams;
  const search = (sp.get('search') || '').trim().slice(0, 200);
  const stage = sp.get('stage') || '';
  const remote = sp.get('remote') || '';

  const wb = whereBuilder(pg);
  wb.add('j.owner_id = ?', p => `j.owner_id = ${p}`, owner);
  if (search) {
    const like = `%${search}%`;
    wb.add(
      '(j.company LIKE ? OR j.role_title LIKE ? OR j.location LIKE ?)',
      (p1, p2, p3) => `(j.company ILIKE ${p1} OR j.role_title ILIKE ${p2} OR COALESCE(j.location, '') ILIKE ${p3})`,
      like,
      like,
      like
    );
  }
  if (stage && stage !== 'all') {
    if (!jobTrackerStages.includes(stage)) throw new HttpError(422, 'Invalid stage filter.');
    wb.add('j.stage = ?', p => `j.stage = ${p}`, stage);
  }
  if (remote && remote !== 'all') {
    if (!remoteTypes.includes(remote)) throw new HttpError(422, 'Invalid remote filter.');
    wb.add('j.remote_type = ?', p => `j.remote_type = ${p}`, remote);
  }

  const [jobRows, resumeRows, stageCounts, interviewStats] = await Promise.all([
    run(`
      SELECT j.*,
        (SELECT COUNT(*) FROM next_job_interviews i WHERE i.job_id = j.id AND i.owner_id = j.owner_id) AS interview_count,
        (SELECT COUNT(*) FROM next_job_drafts d WHERE d.job_id = j.id AND d.owner_id = j.owner_id) AS draft_count
      FROM next_job_tracker_jobs j
      ${wb.where()}
      ORDER BY j.updated_at DESC, j.id DESC
      LIMIT 300
    `, wb.values),
    run(dialectSql(
      'SELECT * FROM next_job_resumes WHERE owner_id = ? ORDER BY is_default DESC, id DESC LIMIT 50',
      'SELECT * FROM next_job_resumes WHERE owner_id = $1 ORDER BY is_default DESC, id DESC LIMIT 50',
      env
    ), [owner]),
    run(dialectSql(
      'SELECT stage, COUNT(*) AS cnt FROM next_job_tracker_jobs WHERE owner_id = ? GROUP BY stage',
      'SELECT stage, COUNT(*) AS cnt FROM next_job_tracker_jobs WHERE owner_id = $1 GROUP BY stage',
      env
    ), [owner]),
    run(dialectSql(
      'SELECT outcome, COUNT(*) AS cnt FROM next_job_interviews WHERE owner_id = ? GROUP BY outcome',
      'SELECT outcome, COUNT(*) AS cnt FROM next_job_interviews WHERE owner_id = $1 GROUP BY outcome',
      env
    ), [owner])
  ]);

  const resumes = resumeRows.map(r => ({
    id: String(r.id),
    label: r.label,
    version_tag: r.version_tag,
    target_role: r.target_role || '',
    file_ref: r.file_ref || '',
    skills: parseJson(r.skills, []),
    summary_notes: r.summary_notes || '',
    is_default: Boolean(r.is_default),
    version: Number(r.version),
    created_at: r.created_at
  }));
  const defaultResumeSkills = resumes.find(r => r.is_default)?.skills || resumes[0]?.skills || [];

  const stageMap = Object.fromEntries(jobTrackerStages.map(s => [s, 0]));
  for (const row of stageCounts) stageMap[row.stage] = Number(row.cnt || 0);

  const submittedTotal = stageMap.applied + stageMap.follow_up + stageMap.interview + stageMap.offer + stageMap.rejected;
  const respondedTotal = stageMap.follow_up + stageMap.interview + stageMap.offer + stageMap.rejected;
  const responseRate = submittedTotal > 0 ? Math.round((respondedTotal / submittedTotal) * 100) : null;

  const jobs = jobRows.map(r => formatJob(r, defaultResumeSkills));
  const todayIso = new Date().toISOString().slice(0, 10);
  const dueFollowUps = jobs.filter(j => j.follow_up_at && j.follow_up_at <= todayIso && !['rejected', 'withdrawn', 'offer'].includes(j.stage));

  let whatsappThreads = null;
  try {
    const [waRow] = await run('SELECT COUNT(*) AS cnt FROM next_lead_conversations');
    whatsappThreads = Number(waRow?.cnt || 0);
  } catch { whatsappThreads = null; }

  return {
    real_application_send_enabled: false,
    real_mail_enabled: env.MAIL_DELIVERY_ENABLED === '1',
    ai_model_configured: false,
    overview: {
      total: Object.values(stageMap).reduce((a, b) => a + b, 0),
      saved: stageMap.saved + stageMap.preparing,
      applied: stageMap.applied + stageMap.follow_up,
      interviews: stageMap.interview,
      offers: stageMap.offer,
      rejected: stageMap.rejected,
      due_follow_ups: dueFollowUps.length,
      stage_counts: stageMap
    },
    analytics: {
      stage_distribution: stageMap,
      submitted_total: submittedTotal,
      response_rate_pct: responseRate,
      interview_outcomes: Object.fromEntries(interviewStats.map(i => [i.outcome, Number(i.cnt)]))
    },
    integrations: {
      supabase_configured: jobHunterConfigured(env),
      job_api_token_configured: Boolean(env.SHIV_JOB_API_TOKEN && env.SHIV_JOB_API_TOKEN.length >= 32),
      whatsapp_automation_enabled: env.NEXT_PUBLIC_LEADS_ENABLED === '1',
      whatsapp_conversations_count: whatsappThreads,
      n8n_workflows_modified: false
    },
    resumes,
    jobs
  };
}

export async function getJobDetailV2(owner, id, run = query) {
  if (!validId(id)) throw new HttpError(404, 'Job not found.');
  const pg = isPg();
  const rows = await run(dialectSql(
    'SELECT * FROM next_job_tracker_jobs WHERE id = ? AND owner_id = ?',
    'SELECT * FROM next_job_tracker_jobs WHERE id = $1 AND owner_id = $2'
  ), [id, owner]);
  if (!rows.length) throw new HttpError(404, 'Job not found.');

  const [drafts, interviews, resumes] = await Promise.all([
    run(dialectSql(
      'SELECT * FROM next_job_drafts WHERE owner_id = ? AND job_id = ? ORDER BY id DESC',
      'SELECT * FROM next_job_drafts WHERE owner_id = $1 AND job_id = $2 ORDER BY id DESC'
    ), [owner, id]),
    run(dialectSql(
      'SELECT * FROM next_job_interviews WHERE owner_id = ? AND job_id = ? ORDER BY scheduled_at ASC, id DESC',
      'SELECT * FROM next_job_interviews WHERE owner_id = $1 AND job_id = $2 ORDER BY scheduled_at ASC, id DESC'
    ), [owner, id]),
    run(dialectSql(
      'SELECT * FROM next_job_resumes WHERE owner_id = ? ORDER BY is_default DESC, id DESC',
      'SELECT * FROM next_job_resumes WHERE owner_id = $1 ORDER BY is_default DESC, id DESC'
    ), [owner])
  ]);
  const defaultSkills = parseJson(resumes[0]?.skills, []);

  return {
    data: formatJob(rows[0], defaultSkills),
    drafts: drafts.map(d => ({
      id: String(d.id),
      job_id: String(d.job_id),
      resume_id: d.resume_id ? String(d.resume_id) : null,
      draft_kind: d.draft_kind,
      title: d.title,
      content: d.content,
      version: Number(d.version),
      updated_at: d.updated_at
    })),
    interviews: interviews.map(i => ({
      id: String(i.id),
      job_id: String(i.job_id),
      round_name: i.round_name,
      scheduled_at: i.scheduled_at,
      prep_notes: i.prep_notes || '',
      outcome: i.outcome,
      outcome_notes: i.outcome_notes || '',
      version: Number(i.version)
    }))
  };
}

export async function createJobV2(owner, input, run = query) {
  const data = jobCreateSchema.parse(input);
  const pg = isPg();
  const res = await run(dialectSql(`
    INSERT INTO next_job_tracker_jobs (
      owner_id, company, role_title, source_url, location, remote_type,
      salary_range, application_deadline, stage, required_skills, description,
      company_notes, company_contacts, company_links, applied_at, follow_up_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_job_tracker_jobs (
      owner_id, company, role_title, source_url, location, remote_type,
      salary_range, application_deadline, stage, required_skills, description,
      company_notes, company_contacts, company_links, applied_at, follow_up_at,
      created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13::jsonb, $14::jsonb, $15, $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [
    owner, data.company, data.role_title, data.source_url, data.location, data.remote_type,
    data.salary_range, data.application_deadline, data.stage, JSON.stringify(data.required_skills),
    data.description, data.company_notes, JSON.stringify(data.company_contacts),
    JSON.stringify(data.company_links), data.applied_at, data.follow_up_at
  ]);
  return { id: insertedId(res, pg), version: 1 };
}

export async function updateJobV2(owner, id, input, move = false, runTx = transaction) {
  if (!validId(id)) throw new HttpError(404, 'Job not found.');
  const { version, ...patch } = (move ? jobStageMoveSchema : jobUpdateSchema).parse(input);
  const pg = isPg();
  return runTx(async connection => {
    const [existing] = await query(dialectSql(
      'SELECT * FROM next_job_tracker_jobs WHERE id = ? AND owner_id = ? FOR UPDATE',
      'SELECT * FROM next_job_tracker_jobs WHERE id = $1 AND owner_id = $2 FOR UPDATE'
    ), [id, owner], connection);
    if (!existing) throw new HttpError(404, 'Job not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Job changed concurrently. Refresh before saving.');

    const sets = [];
    const values = [];
    const assign = (col, val, cast = '') => {
      values.push(val);
      sets.push(pg ? `${col} = $${values.length}${cast}` : `${col} = ?`);
    };

    if (patch.company !== undefined) assign('company', patch.company);
    if (patch.role_title !== undefined) assign('role_title', patch.role_title);
    if (patch.source_url !== undefined) assign('source_url', patch.source_url);
    if (patch.location !== undefined) assign('location', patch.location);
    if (patch.remote_type !== undefined) assign('remote_type', patch.remote_type);
    if (patch.salary_range !== undefined) assign('salary_range', patch.salary_range);
    if (patch.application_deadline !== undefined) assign('application_deadline', patch.application_deadline);
    if (patch.stage !== undefined) {
      assign('stage', patch.stage);
      if (patch.stage === 'applied' && !existing.applied_at && patch.applied_at === undefined) {
        sets.push(pg
          ? "applied_at = COALESCE(applied_at, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)"
          : 'applied_at = COALESCE(applied_at, UTC_DATE())');
      }
    }
    if (patch.required_skills !== undefined) assign('required_skills', JSON.stringify(patch.required_skills), '::jsonb');
    if (patch.description !== undefined) assign('description', patch.description);
    if (patch.company_notes !== undefined) assign('company_notes', patch.company_notes);
    if (patch.company_contacts !== undefined) assign('company_contacts', JSON.stringify(patch.company_contacts), '::jsonb');
    if (patch.company_links !== undefined) assign('company_links', JSON.stringify(patch.company_links), '::jsonb');
    if (patch.applied_at !== undefined) assign('applied_at', patch.applied_at);
    if (patch.follow_up_at !== undefined) assign('follow_up_at', patch.follow_up_at);

    if (!sets.length) return { ok: true, version };
    const sql = pg
      ? `UPDATE next_job_tracker_jobs SET ${sets.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length + 1} AND owner_id = $${values.length + 2} AND version = $${values.length + 3} RETURNING id`
      : `UPDATE next_job_tracker_jobs SET ${sets.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND owner_id = ? AND version = ?`;
    const upd = await query(sql, [...values, id, owner, version], connection);
    if (!affectedCount(upd, pg)) throw new HttpError(409, 'Job changed concurrently. Refresh before saving.');
    return { ok: true, version: version + 1 };
  });
}

export async function createResumeV2(owner, input, runTx = transaction) {
  const data = resumeCreateSchema.parse(input);
  const pg = isPg();
  return runTx(async connection => {
    if (data.is_default) {
      await query(dialectSql(
        'UPDATE next_job_resumes SET is_default = 0 WHERE owner_id = ?',
        'UPDATE next_job_resumes SET is_default = false WHERE owner_id = $1'
      ), [owner], connection);
    }
    const res = await query(dialectSql(`
      INSERT INTO next_job_resumes (
        owner_id, label, version_tag, target_role, file_ref, skills,
        summary_notes, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_job_resumes (
        owner_id, label, version_tag, target_role, file_ref, skills,
        summary_notes, is_default, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `), [owner, data.label, data.version_tag, data.target_role, data.file_ref, JSON.stringify(data.skills), data.summary_notes, pg ? Boolean(data.is_default) : (data.is_default ? 1 : 0)], connection);
    return { id: insertedId(res, pg), version: 1 };
  });
}

export async function createJobDraftV2(owner, jobId, input, run = query) {
  if (!validId(jobId)) throw new HttpError(404, 'Job not found.');
  const pg = isPg();
  const data = draftCreateSchema.parse(input);
  const [job] = await run(dialectSql(
    'SELECT id FROM next_job_tracker_jobs WHERE id = ? AND owner_id = ?',
    'SELECT id FROM next_job_tracker_jobs WHERE id = $1 AND owner_id = $2'
  ), [jobId, owner]);
  if (!job) throw new HttpError(404, 'Job not found.');
  let resumeId = null;
  if (data.resume_id) {
    const [r] = await run(dialectSql(
      'SELECT id FROM next_job_resumes WHERE id = ? AND owner_id = ?',
      'SELECT id FROM next_job_resumes WHERE id = $1 AND owner_id = $2'
    ), [String(data.resume_id), owner]);
    if (!r) throw new HttpError(404, 'Referenced resume not found.');
    resumeId = String(r.id);
  }
  const res = await run(dialectSql(`
    INSERT INTO next_job_drafts (owner_id, job_id, resume_id, draft_kind, title, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_job_drafts (owner_id, job_id, resume_id, draft_kind, title, content, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, jobId, resumeId, data.draft_kind, data.title, data.content]);
  return { id: insertedId(res, pg), version: 1, sent: false, real_delivery_enabled: false };
}

export async function createInterviewV2(owner, jobId, input, run = query) {
  if (!validId(jobId)) throw new HttpError(404, 'Job not found.');
  const pg = isPg();
  const data = interviewCreateSchema.parse(input);
  const [job] = await run(dialectSql(
    'SELECT id FROM next_job_tracker_jobs WHERE id = ? AND owner_id = ?',
    'SELECT id FROM next_job_tracker_jobs WHERE id = $1 AND owner_id = $2'
  ), [jobId, owner]);
  if (!job) throw new HttpError(404, 'Job not found.');
  const res = await run(dialectSql(`
    INSERT INTO next_job_interviews (
      owner_id, job_id, round_name, scheduled_at, prep_notes, outcome, outcome_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_job_interviews (
      owner_id, job_id, round_name, scheduled_at, prep_notes, outcome, outcome_notes, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id
  `), [owner, jobId, data.round_name, toMysqlDt(data.scheduled_at), data.prep_notes, data.outcome, data.outcome_notes]);
  return { id: insertedId(res, pg), version: 1 };
}

export async function updateInterviewV2(owner, jobId, interviewId, input, runTx = transaction) {
  if (!validId(jobId) || !validId(interviewId)) throw new HttpError(404, 'Interview not found.');
  const { version, ...patch } = interviewUpdateSchema.parse(input);
  const pg = isPg();
  return runTx(async connection => {
    const [existing] = await query(dialectSql(
      'SELECT * FROM next_job_interviews WHERE id = ? AND job_id = ? AND owner_id = ? FOR UPDATE',
      'SELECT * FROM next_job_interviews WHERE id = $1 AND job_id = $2 AND owner_id = $3 FOR UPDATE'
    ), [interviewId, jobId, owner], connection);
    if (!existing) throw new HttpError(404, 'Interview not found.');
    if (Number(existing.version) !== version) throw new HttpError(409, 'Interview changed concurrently.');
    const sets = [];
    const vals = [];
    const assign = (col, val) => {
      vals.push(val);
      sets.push(pg ? `${col} = $${vals.length}` : `${col} = ?`);
    };
    if (patch.round_name !== undefined) assign('round_name', patch.round_name);
    if (patch.scheduled_at !== undefined) assign('scheduled_at', toMysqlDt(patch.scheduled_at));
    if (patch.prep_notes !== undefined) assign('prep_notes', patch.prep_notes);
    if (patch.outcome !== undefined) assign('outcome', patch.outcome);
    if (patch.outcome_notes !== undefined) assign('outcome_notes', patch.outcome_notes);
    if (!sets.length) return { ok: true, version };
    const sql = pg
      ? `UPDATE next_job_interviews SET ${sets.join(', ')}, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $${vals.length + 1} AND job_id = $${vals.length + 2} AND owner_id = $${vals.length + 3} AND version = $${vals.length + 4} RETURNING id`
      : `UPDATE next_job_interviews SET ${sets.join(', ')}, version = version + 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND job_id = ? AND owner_id = ? AND version = ?`;
    const upd = await query(sql, [...vals, interviewId, jobId, owner, version], connection);
    if (!affectedCount(upd, pg)) throw new HttpError(409, 'Interview changed concurrently.');
    return { ok: true, version: version + 1 };
  });
}

export async function recordJobFollowUpNotice(owner, jobId, run = query, env = process.env) {
  if (!validId(jobId)) throw new HttpError(404, 'Job not found.');
  const pg = isPg(env);
  const [job] = await run(dialectSql(
    'SELECT id, company, role_title, follow_up_at FROM next_job_tracker_jobs WHERE id = ? AND owner_id = ?',
    'SELECT id, company, role_title, follow_up_at FROM next_job_tracker_jobs WHERE id = $1 AND owner_id = $2',
    env
  ), [jobId, owner]);
  if (!job) throw new HttpError(404, 'Job not found.');
  const dateKey = job.follow_up_at ? String(job.follow_up_at).slice(0, 10) : 'unscheduled';
  const correlationId = deterministicUuid(`job-followup:${owner}:${job.id}:${dateKey}`);
  const res = await run(dialectSql(
    "INSERT IGNORE INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('JOB_FOLLOW_UP', ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
    "INSERT INTO next_system_notifications (code, correlation_id, created_at, updated_at) VALUES ('JOB_FOLLOW_UP', $1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (code, correlation_id) DO NOTHING RETURNING id",
    env
  ), [correlationId]);
  const inserted = affectedCount(res, pg) > 0;
  await run(dialectSql(
    'UPDATE next_job_tracker_jobs SET follow_up_notified_at = UTC_TIMESTAMP() WHERE id = ? AND owner_id = ?',
    'UPDATE next_job_tracker_jobs SET follow_up_notified_at = CURRENT_TIMESTAMP WHERE id = $1 AND owner_id = $2',
    env
  ), [jobId, owner]);
  return {
    recorded: inserted,
    duplicate: !inserted,
    dry_run: true,
    real_delivery_enabled: env.MAIL_DELIVERY_ENABLED === '1',
    correlation_id: correlationId,
    subject: `Job Follow-Up: ${job.role_title} at ${job.company}`
  };
}
