import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  extractGithubSlug,
  lifecycleStates,
  milestoneCreateSchema,
  phaseCreateSchema,
  readinessStates,
  workspaceCreateSchema
} from '../lib/md04-projects.mjs';

test('md04 project workspace schemas validate safe URLs, lifecycle states, and documentation sizes', () => {
  const valid = workspaceCreateSchema.parse({
    title: 'SHIV OS Kernel Refactor',
    lifecycle_state: 'active',
    readiness_state: 'private_draft',
    repository_url: 'https://github.com/shivpatel/kernel',
    technologies: ['Next.js', 'MySQL'],
    docs_markdown: '# Architecture\nClean separation.',
    resource_links: [{ label: 'Design Spec', url: 'https://docs.shivpatel.in/spec' }]
  });
  assert.equal(valid.lifecycle_state, 'active');
  assert.deepEqual(lifecycleStates, ['planning', 'active', 'testing', 'on_hold', 'completed', 'archived']);
  assert.deepEqual(readinessStates, ['private_draft', 'review_ready', 'approved_manual', 'held']);

  assert.equal(workspaceCreateSchema.safeParse({
    title: 'XSS link check',
    repository_url: 'javascript:alert(1)'
  }).success, false);

  assert.equal(workspaceCreateSchema.safeParse({
    title: 'Bad resource URL',
    resource_links: [{ label: 'Bad', url: 'data:text/html,<script>' }]
  }).success, false);

  assert.equal(milestoneCreateSchema.safeParse({
    title: 'QA Signoff',
    due_date: '2026-12-30',
    status: 'achieved'
  }).success, true);

  assert.equal(phaseCreateSchema.safeParse({
    title: 'Phase 1',
    status: 'in_progress'
  }).success, true);
});

test('md04 extractGithubSlug parses github repositories safely', () => {
  assert.equal(extractGithubSlug('https://github.com/ShivPatel/Repo-One.git'), 'shivpatel/repo-one');
  assert.equal(extractGithubSlug('https://evil.test/ShivPatel/Repo-One'), '');
  assert.equal(extractGithubSlug('not-a-url'), '');
});

test('md04 API route enforces admin auth, same-origin, read-only guard, rate limiting, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/project-workspace/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /sameOrigin\(request\)/);
  assert.match(src, /assertWritable\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
});
