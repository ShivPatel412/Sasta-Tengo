-- JH-PG-03: additive local PostgreSQL Job Hunter storage, adapted from 008/009/018.
-- Explicit migration 041. Run through the transactional migration runner only.
-- The four next_job_* tracker tables are deliberately untouched.
SELECT pg_catalog.set_config('search_path', pg_catalog.quote_ident(pg_catalog.current_schema()) || ', pg_catalog, pg_temp', true);

create table job_hunter_jobs (
  id uuid primary key default gen_random_uuid(),
  url_hash text not null unique check (url_hash ~ '^[a-f0-9]{64}$'),
  source text not null check (source in ('remoteok','weworkremotely','rss','linkedin','indeed','wellfound','greenhouse','lever','manual')),
  title text not null check (char_length(trim(title)) between 1 and 250),
  url text not null check (char_length(url) <= 2048 and url ~ '^https?://'),
  description text not null default '' check (char_length(description) <= 16000),
  company text check (char_length(company) <= 250),
  location text check (char_length(location) <= 500),
  published_at timestamptz,
  status text not null default 'discovered',
  created_at timestamptz not null default now()
);

alter table job_hunter_jobs
  add column applied_at timestamptz,
  add column follow_up_completed boolean not null default false;

create table job_hunter_scores (
  job_id uuid primary key references job_hunter_jobs(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  breakdown jsonb not null check (jsonb_typeof(breakdown) = 'object'),
  matched_skills jsonb not null check (jsonb_typeof(matched_skills) = 'array'),
  gaps jsonb not null check (jsonb_typeof(gaps) = 'array'),
  eligibility text not null check (eligibility in ('eligible','ineligible','unknown')),
  salary_fit text not null check (salary_fit in ('match','mismatch','unknown')),
  reasons jsonb not null check (jsonb_typeof(reasons) = 'array'),
  recommendation text not null check (recommendation in ('high','review','archive')),
  updated_at timestamptz not null default now()
);

create table job_hunter_drafts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references job_hunter_jobs(id) on delete cascade,
  kind text not null check (kind in ('resume','application','interview')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and content @> '{"review_required":true}'::jsonb),
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  review_required boolean not null default true check (review_required),
  created_at timestamptz not null default now(),
  unique (job_id, kind, content_hash)
);

create table job_hunter_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references job_hunter_jobs(id) on delete cascade,
  skill text not null check (skill in ('discover','score','resume','application','tracker','interview','help')),
  message text not null check (char_length(trim(message)) between 1 and 3000),
  reason text not null check (char_length(trim(reason)) between 1 and 3000),
  requires_approval boolean not null default true check (requires_approval),
  status text not null default 'queued' check (status = 'queued'),
  content_hash text not null unique check (content_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  check (skill not in ('score','resume','application','interview') or job_id is not null)
);

create table job_hunter_reminders (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references job_hunter_jobs(id) on delete cascade,
  reminder_type text not null check (reminder_type = 'review_followup'),
  send_external_message boolean not null default false check (not send_external_message),
  created_at timestamptz not null default now(),
  unique (job_id, reminder_type)
);


create index job_hunter_follow_up_due on job_hunter_jobs (applied_at, id)
  where status in ('applied','awaiting_reply') and not follow_up_completed;
create function job_hunter_follow_ups(p_days integer default 7)
returns table (id uuid, company text, title text, status text, applied_at timestamptz, follow_up_completed boolean)
language plpgsql stable security invoker SET search_path FROM CURRENT as $$
begin
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'days must be between 1 and 365' using errcode = '22023';
  end if;
  return query select j.id, j.company, j.title, j.status, j.applied_at, j.follow_up_completed
    from job_hunter_jobs j
    where j.status in ('applied','awaiting_reply') and not j.follow_up_completed
      and j.applied_at <= now() - make_interval(days => p_days)
      and not exists (select 1 from job_hunter_reminders r where r.job_id = j.id)
    order by j.applied_at, j.id limit 100;
end;
$$;

-- Required by updateJobStatus in lib/job-hunter.mjs.
ALTER TABLE job_hunter_jobs ADD COLUMN application_notes text;
CREATE INDEX job_hunter_jobs_created ON job_hunter_jobs (created_at, id);
CREATE INDEX job_hunter_tasks_created ON job_hunter_agent_tasks (created_at DESC);
CREATE INDEX job_hunter_scores_recovery ON job_hunter_scores (score, eligibility, recommendation);

CREATE FUNCTION job_hunter_dashboard_stats()
RETURNS TABLE(total bigint,scored bigint,high_match bigint,review_queue bigint,resumes_generated bigint,
 applications_submitted bigint,interviews_scheduled bigint,rejected_archived bigint,sources jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT
 (SELECT count(*) FROM job_hunter_jobs),
 (SELECT count(*) FROM job_hunter_scores),
 (SELECT count(*) FROM job_hunter_scores WHERE score>=80),
 (SELECT count(*) FROM job_hunter_jobs WHERE status IN ('discovered','scored','draft_ready')),
 (SELECT count(*) FROM job_hunter_drafts WHERE kind='resume'),
 (SELECT count(*) FROM job_hunter_jobs WHERE status IN ('applied','interview','offer')),
 (SELECT count(*) FROM job_hunter_jobs WHERE status='interview'),
 (SELECT count(*) FROM job_hunter_jobs WHERE status IN ('rejected','archived')),
 (SELECT COALESCE(jsonb_object_agg(source,total),'{}'::jsonb) FROM
   (SELECT source,count(*) total FROM job_hunter_jobs GROUP BY source) s);
$$;

-- The migration owner and application role are existing local NOLOGIN roles.
-- Limit grants to actual API operations; no anonymous access or DELETE grant.
REVOKE ALL ON job_hunter_jobs, job_hunter_scores, job_hunter_drafts, job_hunter_agent_tasks, job_hunter_reminders FROM PUBLIC, sasta_pg_app;
GRANT SELECT, INSERT, UPDATE ON job_hunter_jobs, job_hunter_scores, job_hunter_drafts TO sasta_pg_app;
GRANT SELECT, INSERT ON job_hunter_agent_tasks, job_hunter_reminders TO sasta_pg_app;
REVOKE ALL ON FUNCTION job_hunter_follow_ups(integer), job_hunter_dashboard_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_hunter_follow_ups(integer), job_hunter_dashboard_stats() TO sasta_pg_app;
