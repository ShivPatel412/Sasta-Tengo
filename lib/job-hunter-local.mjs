// Local Job Hunter storage. No network calls or user-supplied SQL identifiers.
import { query, transaction, assertWritable, HttpError } from './db.mjs';

export const localJobHunterEnabled = (env=process.env) =>
  env.DB_DIALECT === 'postgres' && env.JOB_HUNTER_LOCAL === '1';

const json = JSON.stringify;
const iso = value => value == null ? value : new Date(value).toISOString();
const dates = row => Object.fromEntries(Object.entries(row).map(([k,v]) =>
  [k, ['created_at','updated_at','published_at','applied_at'].includes(k) ? iso(v) : v]));
const safeCount = value => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(503,'Job Hunter count is unavailable.');
  return n;
};
async function safe(work) {
  try { return await work(); }
  catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.code === '23503') throw new HttpError(404,'Job not found.');
    if (error.code === '23505') throw new HttpError(409,'A matching Job Hunter record already exists.');
    throw new HttpError(503,'Job Hunter could not save or read data. Please retry.');
  }
}
export function createLocalJobHunter({run=query, atomic=transaction, writable=assertWritable}={}) {
  const read = (sql, params=[]) => safe(()=>run(sql,params));
  const write = (sql, params=[]) => { writable(); return read(sql,params); };
  return {
    ingest(records) {
      return write(`INSERT INTO job_hunter_jobs(url_hash,source,title,url,description,company,location,published_at,status)
        SELECT url_hash,source,title,url,description,company,location,published_at,status
        FROM jsonb_to_recordset($1::jsonb) AS x(url_hash text,source text,title text,url text,description text,company text,location text,published_at timestamptz,status text)
        ON CONFLICT(url_hash) DO NOTHING RETURNING id,url_hash`,[json(records)]);
    },
    score(d) {
      return write(`INSERT INTO job_hunter_scores(job_id,score,breakdown,matched_skills,gaps,eligibility,salary_fit,reasons,recommendation,updated_at)
        VALUES($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6,$7,$8::jsonb,$9,$10)
        ON CONFLICT(job_id) DO UPDATE SET score=excluded.score,breakdown=excluded.breakdown,matched_skills=excluded.matched_skills,gaps=excluded.gaps,
        eligibility=excluded.eligibility,salary_fit=excluded.salary_fit,reasons=excluded.reasons,recommendation=excluded.recommendation,updated_at=excluded.updated_at
        RETURNING job_id`,[d.job_id,d.score,json(d.breakdown),json(d.matched_skills),json(d.gaps),d.eligibility,d.salary_fit,json(d.reasons),d.recommendation,d.updated_at]);
    },
    draft(d) {
      return write(`INSERT INTO job_hunter_drafts(job_id,kind,content,content_hash,review_required)
        VALUES($1,$2,$3::jsonb,$4,true) ON CONFLICT(job_id,kind,content_hash) DO NOTHING RETURNING id`,
        [d.job_id,d.kind,json(d.content),d.content_hash]);
    },
    task(d) {
      return write(`INSERT INTO job_hunter_agent_tasks(job_id,skill,message,reason,requires_approval,status,content_hash)
        VALUES($1,$2,$3,$4,true,'queued',$5) ON CONFLICT(content_hash) DO NOTHING RETURNING id`,
        [d.job_id,d.skill,d.message,d.reason,d.content_hash]);
    },
    async followUps(days) { return (await read('SELECT * FROM job_hunter_follow_ups($1)',[days])).map(dates); },
    async reminders(records) {
      writable();
      return safe(()=>atomic(async connection=>{
        const ids=records.map(r=>r.job_id);
        // Lock in deterministic order; validation and insert use the same transaction.
        const jobs=await run('SELECT id,status,applied_at,follow_up_completed FROM job_hunter_jobs WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids],connection);
        if(jobs.length!==records.length)throw new HttpError(404,'Job not found.');
        if(jobs.some(j=>!['applied','awaiting_reply'].includes(j.status)||j.follow_up_completed||!j.applied_at||!Number.isFinite(Date.parse(j.applied_at))||Date.parse(j.applied_at)>Date.now()))
          throw new HttpError(409,'Reminders require an applied job with a recorded application date and an incomplete follow-up.');
        return run(`INSERT INTO job_hunter_reminders(job_id,reminder_type,send_external_message)
          SELECT unnest($1::uuid[]),'review_followup',false ON CONFLICT(job_id,reminder_type) DO NOTHING RETURNING id`,[ids],connection);
      }));
    },
    async findByUrlHash(hash) {
      const [job] = await read('SELECT id FROM job_hunter_jobs WHERE url_hash=$1', [hash]);
      return job;
    },
    async list({page,limit,source,status,statuses=[],search,location,role,sMin,sMax}) {
      const params=[];const bind=v=>{params.push(v);return '$'+params.length;};
      const filters=[];
      if(source&&source!=='all')filters.push('j.source='+bind(source));
      if(statuses.length)filters.push('j.status=ANY('+bind(statuses)+'::text[])');
      else if(status)filters.push('j.status='+bind(status));
      if(search){const p=bind(String(search).slice(0,250));filters.push(`(strpos(lower(j.title),lower(${p}::text))>0 OR strpos(lower(coalesce(j.company,'')),lower(${p}::text))>0 OR strpos(lower(coalesce(j.location,'')),lower(${p}::text))>0)`);}
      if(location)filters.push(`strpos(lower(coalesce(j.location,'')),lower(${bind(location)}::text))>0`);
      if(role)filters.push(`strpos(lower(j.title),lower(${bind(role)}::text))>0`);
      if(sMin!==undefined)filters.push('s.score>='+bind(Number(sMin)));
      if(sMax!==undefined)filters.push('s.score<='+bind(Number(sMax)));
      const where=filters.length?'WHERE '+filters.join(' AND '):'';
      const l=bind(limit),o=bind((page-1)*limit);
      // One snapshot for page and exact count, including an empty out-of-range page.
      const [result]=await read(`WITH filtered AS (
        SELECT j.*, CASE WHEN s.job_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(to_jsonb(s)) END AS scores
        FROM job_hunter_jobs j LEFT JOIN job_hunter_scores s ON s.job_id=j.id ${where}
      ), paged AS (
        SELECT f.*,coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'kind',d.kind,'created_at',d.created_at,'review_required',d.review_required) ORDER BY d.created_at DESC,d.id)
          FROM job_hunter_drafts d WHERE d.job_id=f.id),'[]'::jsonb) AS drafts
        FROM filtered f ORDER BY f.created_at DESC,f.id LIMIT ${l} OFFSET ${o}
      )
      SELECT (SELECT count(*) FROM filtered) AS total,
        coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC,p.id) FROM paged p),'[]'::jsonb) AS jobs`,params);
      return {configured:true,jobs:result.jobs.map(dates),total:safeCount(result.total),page,limit};
    },
    async details(id) {
      const [row]=await read(`SELECT j.*,coalesce((SELECT jsonb_agg(to_jsonb(s)) FROM job_hunter_scores s WHERE s.job_id=j.id),'[]'::jsonb) AS scores,
        coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC,d.id) FROM job_hunter_drafts d WHERE d.job_id=j.id),'[]'::jsonb) AS drafts,
        coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id) FROM job_hunter_reminders r WHERE r.job_id=j.id),'[]'::jsonb) AS reminders
        FROM job_hunter_jobs j WHERE j.id=$1`,[id]);
      if(!row)throw new HttpError(404,'Job not found.');
      return {configured:true,job:dates(row)};
    },
    async stats() {
      const [row]=await read('SELECT * FROM job_hunter_dashboard_stats()');
      if(!row)throw new HttpError(503,'Job Hunter statistics are unavailable.');
      return {configured:true,...Object.fromEntries(Object.entries(row).map(([k,v])=>[k,k==='sources'?v:safeCount(v)]))};
    },
    status(id,d) {
      return write(`UPDATE job_hunter_jobs SET status=$2,
        applied_at=CASE WHEN $2='applied' THEN $3::timestamptz ELSE applied_at END,
        application_notes=coalesce($4::text,application_notes) WHERE id=$1 RETURNING id`,
        [id,d.status,d.applied_at??null,d.application_notes??null]);
    },
    async draftKind(id) { return (await read('SELECT id,kind FROM job_hunter_drafts WHERE id=$1',[id]))[0]; },
    async editDraft(id,d) {
      const rows=await write('UPDATE job_hunter_drafts SET content=$2::jsonb,content_hash=$3,review_required=true WHERE id=$1 RETURNING id',[id,json(d.content),d.content_hash]);
      if(!rows.length)throw new HttpError(404,'Draft not found.');
    },
    async tasks() { return {configured:true,tasks:(await read('SELECT * FROM job_hunter_agent_tasks ORDER BY created_at DESC,id LIMIT 30')).map(dates)}; },
    async recovery(mode) {
      const filter=mode==='score'?'s.job_id IS NULL':"s.score>=70 AND s.eligibility='eligible' AND s.recommendation IN ('high','review') AND s.salary_fit<>'mismatch' AND NOT EXISTS (SELECT 1 FROM job_hunter_drafts d WHERE d.job_id=j.id AND d.kind=$1)";
      if(!['score','resume','application'].includes(mode))throw new HttpError(422,'Invalid recovery mode.');
      return (await read(`SELECT j.* FROM job_hunter_jobs j LEFT JOIN job_hunter_scores s ON s.job_id=j.id
        WHERE j.status IN ('discovered','scored','draft_ready') AND ${filter} ORDER BY j.created_at,j.id LIMIT 20`,mode==='score'?[]:[mode])).map(dates);
    }
  };
}
export const localJobHunter=createLocalJobHunter();
