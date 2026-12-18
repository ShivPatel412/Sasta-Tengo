-- Execute only after 041 in the same transaction, in sasta_pg05_val.
-- The caller must roll the entire transaction back; no historical data is imported.
DO $$
BEGIN
  IF current_database() <> 'sasta_tengo' OR current_schema() <> 'sasta_pg05_val' THEN
    RAISE EXCEPTION 'Validation schema required';
  END IF;
  IF NOT has_schema_privilege('sasta_pg_runtime', current_schema(), 'USAGE')
     OR has_schema_privilege('sasta_pg_runtime', current_schema(), 'CREATE') THEN
    RAISE EXCEPTION 'Unexpected runtime schema privileges';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('job_hunter_jobs'), ('job_hunter_scores'), ('job_hunter_drafts'), ('job_hunter_agent_tasks'), ('job_hunter_reminders')) AS t(name)
    WHERE NOT has_table_privilege('sasta_pg_runtime', format('%I.%I',current_schema(),t.name), 'SELECT')
       OR NOT has_table_privilege('sasta_pg_runtime', format('%I.%I',current_schema(),t.name), 'INSERT')
       OR has_table_privilege('sasta_pg_runtime', format('%I.%I',current_schema(),t.name), 'DELETE')
  ) THEN
    RAISE EXCEPTION 'Unexpected table privileges';
  END IF;
  IF NOT has_function_privilege('sasta_pg_runtime', format('%I.job_hunter_follow_ups(integer)',current_schema()), 'EXECUTE')
    OR NOT has_function_privilege('sasta_pg_runtime', format('%I.job_hunter_dashboard_stats()',current_schema()), 'EXECUTE') THEN
    RAISE EXCEPTION 'Runtime function grant missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE n.nspname=current_schema() AND p.proname IN ('job_hunter_follow_ups','job_hunter_dashboard_stats') AND a.grantee=0 AND a.privilege_type='EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Public function execution allowed';
  END IF;
END $$;

SET LOCAL ROLE sasta_pg_runtime;

DO $$
DECLARE
  job uuid;
  added integer;
  due integer;
  totals record;
BEGIN
  IF current_schema() <> 'sasta_pg05_val' THEN RAISE EXCEPTION 'Unexpected schema'; END IF;
  INSERT INTO job_hunter_jobs(url_hash,source,title,url,status,applied_at)
    VALUES (repeat('a',64),'manual','Synthetic validation job','https://example.invalid/job','applied',now()-interval '10 days')
    RETURNING id INTO job;
  INSERT INTO job_hunter_jobs(url_hash,source,title,url) VALUES(repeat('a',64),'manual','Duplicate','https://example.invalid/job')
    ON CONFLICT(url_hash) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  IF added <> 0 THEN RAISE EXCEPTION 'Job dedup failed'; END IF;

  INSERT INTO job_hunter_scores(job_id,score,breakdown,matched_skills,gaps,eligibility,salary_fit,reasons,recommendation)
    VALUES(job,80,'{}','[]','[]','eligible','match','[]','high');
  BEGIN
    UPDATE job_hunter_scores SET score=101 WHERE job_id=job;
    RAISE EXCEPTION 'Out of range score accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO job_hunter_drafts(job_id,kind,content,content_hash)
    VALUES(job,'resume','{"review_required":true}',repeat('b',64));
  INSERT INTO job_hunter_drafts(job_id,kind,content,content_hash)
    VALUES(job,'resume','{"review_required":true}',repeat('b',64)) ON CONFLICT(job_id,kind,content_hash) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  IF added <> 0 THEN RAISE EXCEPTION 'Draft dedup failed'; END IF;
  BEGIN
    INSERT INTO job_hunter_drafts(job_id,kind,content,content_hash) VALUES(job,'resume','{}',repeat('c',64));
    RAISE EXCEPTION 'Unreviewable draft accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO job_hunter_agent_tasks(job_id,skill,message,reason,content_hash)
    VALUES(job,'score','Synthetic review','Validation only',repeat('d',64));
  BEGIN
    INSERT INTO job_hunter_agent_tasks(job_id,skill,message,reason,requires_approval,content_hash)
      VALUES(job,'score','Synthetic review','Validation only',false,repeat('e',64));
    RAISE EXCEPTION 'Unapproved task accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  SELECT count(*) INTO due FROM job_hunter_follow_ups(7) f WHERE f.id=job;
  IF due <> 1 THEN RAISE EXCEPTION 'Follow-up selection failed'; END IF;
  INSERT INTO job_hunter_reminders(job_id,reminder_type) VALUES(job,'review_followup');
  SELECT count(*) INTO due FROM job_hunter_follow_ups(7) f WHERE f.id=job;
  IF due <> 0 THEN RAISE EXCEPTION 'Follow-up exclusion failed'; END IF;
  BEGIN
    INSERT INTO job_hunter_reminders(job_id,reminder_type,send_external_message) VALUES(job,'review_followup',true);
    RAISE EXCEPTION 'External message flag accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  SELECT * INTO totals FROM job_hunter_dashboard_stats();
  IF totals.total <> 1 OR totals.scored <> 1 OR totals.high_match <> 1 OR totals.resumes_generated <> 1 THEN
    RAISE EXCEPTION 'Dashboard aggregates failed';
  END IF;

  RAISE NOTICE 'PASS: UUID storage, runtime privileges, deduplication, score bounds, approval constraints, follow-ups and statistics';
END $$;
RESET ROLE;
