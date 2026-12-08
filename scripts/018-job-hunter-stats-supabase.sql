-- PREPARED ONLY. Existing Job Hunter Supabase database, NEVER n8n PostgreSQL.
-- Review existing schema 008/009 first. No data import and no new database.
CREATE OR REPLACE FUNCTION public.job_hunter_dashboard_stats()
RETURNS TABLE(total bigint,scored bigint,high_match bigint,review_queue bigint,resumes_generated bigint,
 applications_submitted bigint,interviews_scheduled bigint,rejected_archived bigint,sources jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT
 (SELECT count(*) FROM public.job_hunter_jobs),
 (SELECT count(*) FROM public.job_hunter_scores),
 (SELECT count(*) FROM public.job_hunter_scores WHERE score>=80),
 (SELECT count(*) FROM public.job_hunter_jobs WHERE status IN ('discovered','scored','draft_ready')),
 (SELECT count(*) FROM public.job_hunter_drafts WHERE kind='resume'),
 (SELECT count(*) FROM public.job_hunter_jobs WHERE status IN ('applied','interview','offer')),
 (SELECT count(*) FROM public.job_hunter_jobs WHERE status='interview'),
 (SELECT count(*) FROM public.job_hunter_jobs WHERE status IN ('rejected','archived')),
 (SELECT COALESCE(jsonb_object_agg(source,total),'{}'::jsonb) FROM
   (SELECT source,count(*) total FROM public.job_hunter_jobs GROUP BY source) s);
$$;
REVOKE ALL ON FUNCTION public.job_hunter_dashboard_stats() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.job_hunter_dashboard_stats() TO service_role;
