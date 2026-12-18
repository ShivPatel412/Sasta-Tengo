import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import {
  getJobsWorkspaceData,
  getJobDetailV2,
  createJobV2,
  updateJobV2,
  createResumeV2,
  createJobDraftV2,
  createInterviewV2,
  updateInterviewV2,
  recordJobFollowUpNotice
} from '../lib/md08-jobs.mjs';
import {
  getMasterSettings,
  saveMasterSettings,
  exportSelectedWorkspaceData
} from '../lib/md09-settings.mjs';
import { revokeSession } from '../lib/auth.mjs';
import { loadAppearance, saveAppearance } from '../lib/dashboard-preferences.mjs';

const RUN_LIVE = process.env.PG06B_JOBS_SETTINGS === '1';
const sha = v => createHash('sha256').update(String(v)).digest('hex');

test('PG-06B.08 Job Hunter & Master Settings Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const created = {
    ownerId: null,
    notifCorrelationIds: []
  };
  let cleanupDone = false;

  try {
    const [owner] = await query(
      'INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id,name,email',
      [`JS Owner ${suffix}`, `js-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    created.ownerId = owner.id;

    // 1. Job Hunter Resumes + Default Switch
    const r1 = await createResumeV2(owner.id, {
      label: `Backend Resume ${suffix}`,
      version_tag: 'v1',
      target_role: 'Staff Backend Engineer',
      file_ref: 'resumes/backend-v1.pdf',
      skills: ['Node.js', 'MySQL'],
      is_default: true
    });
    assert.ok(r1.id);

    const r2 = await createResumeV2(owner.id, {
      label: `PG Resume ${suffix}`,
      version_tag: 'v2',
      target_role: 'Principal Platform Engineer',
      file_ref: 'resumes/platform-v2.pdf',
      skills: ['PostgreSQL', 'Node.js', 'Docker'],
      summary_notes: 'PostgreSQL migration lead',
      is_default: true
    });
    assert.ok(r2.id);

    const defRows = await query(
      'SELECT id, is_default FROM next_job_resumes WHERE owner_id = $1 ORDER BY id ASC',
      [owner.id]
    );
    assert.equal(defRows.length, 2);
    assert.equal(defRows[0].is_default, false);
    assert.equal(defRows[1].is_default, true);

    // 2. Job CRUD + Stage Move + Optimistic Concurrency
    const todayIso = new Date().toISOString().slice(0, 10);
    const job = await createJobV2(owner.id, {
      company: `Acme PG ${suffix}`,
      role_title: 'Staff Systems Engineer',
      source_url: `https://jobs.example.invalid/${suffix}`,
      location: 'Bengaluru',
      remote_type: 'hybrid',
      salary_range: '50-70 LPA',
      application_deadline: todayIso,
      stage: 'preparing',
      required_skills: ['PostgreSQL', 'Node.js', 'Rust'],
      description: 'Build reliable distributed services.',
      company_notes: 'Strong systems culture.',
      company_contacts: [{ name: 'Hiring Lead', role: 'EM', note: 'Referred' }],
      company_links: [{ label: 'Eng Blog', url: 'https://eng.example.invalid/blog' }],
      follow_up_at: todayIso
    });
    assert.ok(job.id);
    assert.equal(job.version, 1);

    const upd = await updateJobV2(owner.id, job.id, {
      version: 1,
      company: `Acme PG ${suffix}`,
      role_title: 'Staff Systems Engineer',
      remote_type: 'hybrid',
      stage: 'preparing',
      required_skills: ['PostgreSQL', 'Node.js', 'Rust'],
      company_notes: 'Updated systems notes.',
      follow_up_at: todayIso
    }, false);
    assert.equal(upd.version, 2);

    const movedApplied = await updateJobV2(owner.id, job.id, {
      version: 2,
      stage: 'applied'
    }, true);
    assert.equal(movedApplied.version, 3);

    await assert.rejects(
      () => updateJobV2(owner.id, job.id, { version: 2, stage: 'interview' }, true),
      err => err?.status === 409
    );

    const moved = await updateJobV2(owner.id, job.id, { version: 3, stage: 'interview' }, true);
    assert.equal(moved.version, 4);

    // 3. Drafts & Interviews
    const draft = await createJobDraftV2(owner.id, job.id, {
      resume_id: r2.id,
      draft_kind: 'cover_letter',
      title: `Cover Letter ${suffix}`,
      content: 'Synthetic cover letter body for PostgreSQL role.'
    });
    assert.equal(draft.sent, false);
    assert.equal(draft.real_delivery_enabled, false);

    const iv = await createInterviewV2(owner.id, job.id, {
      round_name: 'Architecture Deep Dive',
      scheduled_at: `${todayIso}T14:30:00Z`,
      prep_notes: 'Review PostgreSQL locking.',
      outcome: 'scheduled'
    });
    assert.equal(iv.version, 1);

    const ivUpd = await updateInterviewV2(owner.id, job.id, iv.id, {
      version: 1,
      outcome: 'passed',
      outcome_notes: 'Strong systems signal'
    });
    assert.equal(ivUpd.version, 2);

    await assert.rejects(
      () => updateInterviewV2(owner.id, job.id, iv.id, { version: 1, outcome: 'rejected' }),
      err => err?.status === 409
    );

    // 4. Follow-up Notification (first + duplicate idempotency)
    const firstNotice = await recordJobFollowUpNotice(owner.id, job.id);
    assert.equal(firstNotice.recorded, true);
    assert.equal(firstNotice.duplicate, false);
    assert.equal(firstNotice.dry_run, true);
    created.notifCorrelationIds.push(firstNotice.correlation_id);

    const dupNotice = await recordJobFollowUpNotice(owner.id, job.id);
    assert.equal(dupNotice.recorded, false);
    assert.equal(dupNotice.duplicate, true);
    assert.equal(dupNotice.correlation_id, firstNotice.correlation_id);

    // 5. Workspace Query, Filters, Deterministic Match & Detail
    const ws = await getJobsWorkspaceData(
      owner.id,
      new URL(`https://local.test/api/admin/jobs-v2?search=${suffix}&stage=interview&remote=hybrid`)
    );
    assert.equal(ws.jobs.length, 1);
    assert.equal(ws.overview.total, 1);
    assert.equal(ws.overview.interviews, 1);
    assert.equal(ws.overview.due_follow_ups, 1);
    assert.ok(ws.jobs[0].applied_at, 'moving to applied auto-populated applied_at');
    assert.equal(ws.jobs[0].match.deterministic_score, 67);
    assert.deepEqual(ws.jobs[0].match.matched_skills, ['PostgreSQL', 'Node.js']);
    assert.deepEqual(ws.jobs[0].match.missing_skills, ['Rust']);
    assert.equal(ws.jobs[0].match.ai_score, null);
    assert.equal(ws.analytics.interview_outcomes.passed, 1);

    const detail = await getJobDetailV2(owner.id, job.id);
    assert.equal(detail.drafts.length, 1);
    assert.equal(detail.interviews.length, 1);

    // 6. Master Settings + Optimistic Conflict + Export + Session Revocation
    const currentTok = randomBytes(32).toString('hex');
    const otherTok = randomBytes(32).toString('hex');
    await query(
      "INSERT INTO next_sessions(token_hash,user_id,expires_at) VALUES($1,$2,CURRENT_TIMESTAMP + INTERVAL '1 day'),($3,$2,CURRENT_TIMESTAMP + INTERVAL '1 day')",
      [sha(currentTok), owner.id, sha(otherTok)]
    );

    const initialSettings = await getMasterSettings(owner, { token: currentTok });
    assert.equal(initialSettings.settings.version, 0);
    assert.equal(initialSettings.sessions.length, 2);
    assert.equal(initialSettings.sessions.filter(s => s.current).length, 1);
    const otherSession = initialSettings.sessions.find(s => !s.current);
    assert.ok(otherSession?.id);

    const save1 = await saveMasterSettings(owner.id, {
      display_title: `Architect ${suffix}`,
      bio_note: 'PG verification',
      theme_mode: 'dark',
      density: 'compact',
      reduced_motion: true,
      currency: 'USD',
      hidden_modules: ['funny-reels'],
      notification_categories: ['tasks', 'jobs'],
      quiet_hours_start: '23:00',
      quiet_hours_end: '07:00',
      version: 0
    });
    assert.deepEqual(save1, { ok: true, version: 1 });

    const save2 = await saveMasterSettings(owner.id, {
      theme_mode: 'light',
      reduced_motion: false,
      version: 1
    });
    assert.deepEqual(save2, { ok: true, version: 2 });

    await assert.rejects(
      () => saveMasterSettings(owner.id, { theme_mode: 'system', version: 1 }),
      err => err?.status === 409
    );

    const loadedSettings = await getMasterSettings(owner, { token: currentTok });
    assert.equal(loadedSettings.settings.version, 2);
    assert.equal(loadedSettings.settings.theme_mode, 'light');
    assert.equal(loadedSettings.settings.reduced_motion, false);
    assert.equal(loadedSettings.settings.currency, 'USD');
    assert.deepEqual(loadedSettings.settings.hidden_modules, ['funny-reels']);

    const exported = await exportSelectedWorkspaceData(owner.id, 'settings,jobs,tasks,projects,experiences');
    assert.equal(exported.data.settings.display_title, `Architect ${suffix}`);
    assert.equal(exported.data.jobs.length, 1);

    await revokeSession(owner.id, String(otherSession.id), currentTok, query);
    const remainingSessions = await query('SELECT token_hash FROM next_sessions WHERE user_id = $1', [owner.id]);
    assert.equal(remainingSessions.length, 1);
    assert.equal(remainingSessions[0].token_hash, sha(currentTok));

    // 7. Dashboard Preferences (full save + partial ON CONFLICT upsert)
    const defPref = await loadAppearance(owner.id, query);
    assert.equal(defPref.fontStyle, 'mono');

    await saveAppearance(owner.id, {
      primary: '#112233',
      secondary: '#445566',
      dark: '#09090b',
      white: '#fafafa',
      fontStyle: 'serif',
      textSize: 15,
      headingSize: 38
    }, query);

    const partial = await saveAppearance(owner.id, {
      primary: '#1a2b3c',
      secondary: '#4d5e6f'
    }, query);
    assert.equal(partial.fontStyle, 'serif');
    assert.equal(partial.textSize, 15);
    assert.equal(partial.headingSize, 38);

    const fetchedPref = await loadAppearance(owner.id, query);
    assert.equal(fetchedPref.primary, '#1a2b3c');
    assert.equal(fetchedPref.fontStyle, 'serif');
  } finally {
    try {
      if (created.notifCorrelationIds.length) {
        await query(
          'DELETE FROM next_system_notifications WHERE correlation_id = ANY($1)',
          [created.notifCorrelationIds]
        );
      }
      if (created.ownerId) {
        await query('DELETE FROM next_job_interviews WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_job_drafts WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_job_tracker_jobs WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_job_resumes WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_master_user_settings WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_dashboard_preferences WHERE user_id = $1', [created.ownerId]);
        await query('DELETE FROM next_sessions WHERE user_id = $1', [created.ownerId]);
        await query('DELETE FROM users WHERE id = $1', [created.ownerId]);
        const [rem] = await query('SELECT COUNT(*)::int AS cnt FROM next_job_tracker_jobs WHERE owner_id = $1', [created.ownerId]);
        const [remS] = await query('SELECT COUNT(*)::int AS cnt FROM next_master_user_settings WHERE owner_id = $1', [created.ownerId]);
        const [remP] = await query('SELECT COUNT(*)::int AS cnt FROM next_dashboard_preferences WHERE user_id = $1', [created.ownerId]);
        const [remU] = await query('SELECT COUNT(*)::int AS cnt FROM users WHERE id = $1', [created.ownerId]);
        cleanupDone = Number(rem.cnt) === 0 && Number(remS.cnt) === 0 && Number(remP.cnt) === 0 && Number(remU.cnt) === 0;
      }
    } finally {
      await closePostgresDatabase();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.08 rows cleaned up');
});
