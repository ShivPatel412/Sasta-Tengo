import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  computeDeterministicMatch,
  draftCreateSchema,
  interviewCreateSchema,
  jobCreateSchema,
  jobTrackerStages,
  resumeCreateSchema
} from '../lib/md08-jobs.mjs';

test('md08 schemas validate 8 job tracker stages, safe URLs, resumes, drafts, and interviews', () => {
  const valid = jobCreateSchema.parse({
    company: 'Vercel',
    role_title: 'Staff Systems Engineer',
    source_url: 'https://vercel.com/careers/123',
    location: 'Remote',
    remote_type: 'remote',
    salary_range: '₹60L–₹80L',
    stage: 'preparing',
    required_skills: ['TypeScript', 'Next.js', 'MySQL'],
    company_contacts: [{ name: 'Jordan Lee', role: 'EM', note: 'LinkedIn intro' }],
    company_links: [{ label: 'Engineering Blog', url: 'https://vercel.com/blog' }]
  });
  assert.equal(valid.stage, 'preparing');
  assert.equal(jobTrackerStages.length, 8);

  assert.equal(jobCreateSchema.safeParse({
    company: 'Evil',
    role_title: 'Role',
    source_url: 'javascript:alert(1)'
  }).success, false);

  assert.equal(resumeCreateSchema.safeParse({
    label: 'Backend CV',
    file_ref: '../etc/passwd'
  }).success, false);

  assert.equal(draftCreateSchema.safeParse({
    draft_kind: 'cover_letter',
    title: 'Intro Note',
    content: 'Draft body'
  }).success, true);

  assert.equal(interviewCreateSchema.safeParse({
    round_name: 'Architecture Loop',
    outcome: 'scheduled'
  }).success, true);
});

test('md08 deterministic job match computes skill overlap and marks AI scores unavailable', () => {
  const res = computeDeterministicMatch(['Next.js', 'MySQL', 'Docker', 'Go'], ['next.js', 'Docker']);
  assert.equal(res.deterministic_score, 50);
  assert.deepEqual(res.matched_skills, ['Next.js', 'Docker']);
  assert.deepEqual(res.missing_skills, ['MySQL', 'Go']);
  assert.equal(res.ai_score, null);
  assert.match(res.ai_status, /Unavailable/);
});

test('md08 API route enforces admin auth, same-origin, read-only guard, rate limit, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/jobs-v2/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /sameOrigin\(request\)/);
  assert.match(src, /assertWritable\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
});
