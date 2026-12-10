import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { transaction, query, closePostgresDatabase } from '../lib/db.mjs';
import { saveJobDraft, updateJobDraft } from '../lib/job-hunter.mjs';
import { localJobHunter } from '../lib/job-hunter-local.mjs';

const RUN_LIVE = process.env.JHPG08A_LIVE === '1';

class RollbackSentinel extends Error {
  constructor() {
    super('JH-PG-08A intentional rollback');
  }
}

test('JH-PG-08A resume, application, and interview drafts (rollback-only on sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 60000
}, async (t) => {
  const prevReadOnly = process.env.MIGRATION_READ_ONLY;
  const prevToken = process.env.SHIV_JOB_API_TOKEN;
  const prevLocal = process.env.JOB_HUNTER_LOCAL;
  t.after(async () => {
    if (prevReadOnly === undefined) delete process.env.MIGRATION_READ_ONLY; else process.env.MIGRATION_READ_ONLY = prevReadOnly;
    if (prevToken === undefined) delete process.env.SHIV_JOB_API_TOKEN; else process.env.SHIV_JOB_API_TOKEN = prevToken;
    if (prevLocal === undefined) delete process.env.JOB_HUNTER_LOCAL; else process.env.JOB_HUNTER_LOCAL = prevLocal;
    await closePostgresDatabase();
  });

  process.env.DB_DIALECT = 'postgres';
  process.env.PG_MIGRATION_STAGING = '1';
  process.env.PGAPP_SCHEMA = 'sasta_pg05_val';
  process.env.JOB_HUNTER_LOCAL = '1';
  process.env.MIGRATION_READ_ONLY = '0';
  const token = `jhpg08a_${randomBytes(20).toString('hex')}`;
  process.env.SHIV_JOB_API_TOKEN = token;

  const suffix = randomBytes(6).toString('hex');
  const url = `https://example.invalid/jobs/jh-pg-08a-${suffix}`;
  const urlHash = createHash('sha256').update(url).digest('hex');
  const verifiedProfile = 'Synthetic verified candidate profile for JH-PG-08A validation.';

  const mkReq = (bodyObj) => new Request('http://localhost/api/job-hunter/draft', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(bodyObj)
  });

  const synthResume = {
    headline: 'Senior Web & Next.js Developer',
    summary: 'Synthetic tailored resume summary for JH-PG-08A.',
    ordered_skills: ['Next.js', 'React.js', 'WordPress'],
    experience_bullets: [{ employer: 'Bugle Technologies', bullet: 'Built responsive Next.js and WordPress apps.' }],
    projects: ['Portfolio Platform'],
    missing_facts: ['Notice period'],
    review_required: true
  };
  const synthApplication = {
    cover_letter: 'Synthetic cover letter tailored for the target role under 250 words.',
    recruiter_message: 'Synthetic concise outreach note.',
    screening_answers: [{ question: 'Remote availability?', draft: 'Available remotely from India.', requires_confirmation: true }],
    questions_for_candidate: ['Confirm notice period before submitting.'],
    review_required: true
  };
  const synthInterview = {
    questions: [{ question: 'Describe Next.js SSR vs CSR.', focus: 'Architecture', answer_outline: ['Compare rendering', 'Tradeoffs'] }],
    coding_exercises: ['Build a debounced search input'],
    study_plan: ['Review PostgreSQL indexing'],
    questions_to_ask_interviewer: ['How are deployments validated?'],
    review_required: true
  };

  let capturedJobId = null;

  // 1. Job relationship FK enforcement (missing job_id -> 404, isolated from main tx)
  const missingRes = await saveJobDraft(
    mkReq({ id: '22222222-2222-4222-8222-222222222222', verified_profile: verifiedProfile, ai: synthResume }),
    'resume'
  );
  assert.equal(missingRes.status, 404);

  await assert.rejects(
    () => transaction(async () => {
      // 2. Insert synthetic job inside transaction
      const [inserted] = await localJobHunter.ingest([{
        url_hash: urlHash,
        source: 'manual',
        title: `JH-PG-08A Synthetic Role ${suffix}`,
        url,
        description: 'Synthetic role for draft testing',
        company: 'SynthCorp',
        location: 'Remote, India',
        published_at: '2026-12-10T00:00:00.000Z',
        status: 'scored'
      }]);
      capturedJobId = inserted.id;
      assert.ok(capturedJobId);

      // 3. Mandatory human-review flag enforcement (review_required: false -> 422)
      for (const [kind, ai] of Object.entries({ resume: synthResume, application: synthApplication, interview: synthInterview })) {
        const badRes = await saveJobDraft(
          mkReq({ job_id: capturedJobId, verified_profile: verifiedProfile, ai: { ...ai, review_required: false } }),
          kind
        );
        assert.equal(badRes.status, 422);
      }

      // 4. Create resume, application, and interview drafts
      for (const [kind, ai] of Object.entries({ resume: synthResume, application: synthApplication, interview: synthInterview })) {
        const createRes = await saveJobDraft(mkReq({ job_id: capturedJobId, verified_profile: verifiedProfile, ai }), kind);
        assert.equal(createRes.status, 200);
        const created = await createRes.json();
        assert.deepEqual(created, {
          saved: true,
          job_id: capturedJobId,
          kind,
          status: 'draft',
          review_required: true,
          duplicate: false
        });

        // 5. Duplicate prevention on identical content
        const dupRes = await saveJobDraft(mkReq({ job_id: capturedJobId, verified_profile: verifiedProfile, ai }), kind);
        assert.equal(dupRes.status, 200);
        const dupJson = await dupRes.json();
        assert.equal(dupJson.duplicate, true);
        assert.equal(dupJson.review_required, true);
      }

      // 6. Verify job relationship and persisted review_required flags via details()
      const detail = await localJobHunter.details(capturedJobId);
      assert.equal(detail.job.drafts.length, 3);
      assert.ok(detail.job.drafts.every(d => d.review_required === true));

      const byKind = Object.fromEntries(detail.job.drafts.map(d => [d.kind, d]));
      assert.ok(byKind.resume && byKind.application && byKind.interview);

      // 7. Edit each draft and verify updated content + preserved review_required = true
      const editResume = await updateJobDraft(byKind.resume.id, { ...synthResume, headline: 'Edited Resume Headline', review_required: false });
      assert.equal(editResume.ok, true);
      const editApp = await updateJobDraft(byKind.application.id, { ...synthApplication, recruiter_message: 'Edited outreach note.' });
      assert.equal(editApp.ok, true);
      const editInt = await updateJobDraft(byKind.interview.id, { ...synthInterview, study_plan: ['Edited study plan'] });
      assert.equal(editInt.ok, true);

      // Invalid edit (cover letter > 250 words -> 422, missing draft -> 404)
      await assert.rejects(
        () => updateJobDraft(byKind.application.id, { ...synthApplication, cover_letter: 'word '.repeat(251) }),
        err => err?.name === 'ZodError'
      );
      await assert.rejects(
        () => updateJobDraft('22222222-2222-4222-8222-222222222222', synthResume),
        err => err?.status === 404
      );

      const afterEdit = await localJobHunter.details(capturedJobId);
      const editedByKind = Object.fromEntries(afterEdit.job.drafts.map(d => [d.kind, d]));
      assert.equal(editedByKind.resume.content.headline, 'Edited Resume Headline');
      assert.equal(editedByKind.application.content.recruiter_message, 'Edited outreach note.');
      assert.deepEqual(editedByKind.interview.content.study_plan, ['Edited study plan']);
      assert.ok(afterEdit.job.drafts.every(d => d.review_required === true));

      // Trigger rollback so zero test records remain
      throw new RollbackSentinel();
    }),
    err => err instanceof RollbackSentinel
  );

  // 8. Verify zero test records remain after rollback
  const [remJob] = await query('SELECT COUNT(*)::int AS cnt FROM job_hunter_jobs WHERE url_hash = $1', [urlHash]);
  const [remDrafts] = await query('SELECT COUNT(*)::int AS cnt FROM job_hunter_drafts WHERE job_id = $1', [capturedJobId]);
  assert.equal(remJob.cnt, 0);
  assert.equal(remDrafts.cnt, 0);
});
