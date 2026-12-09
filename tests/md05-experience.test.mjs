import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  calculateMonthsTenure,
  employmentTypes,
  exportExperienceData,
  extendedExperienceCreateSchema,
  portfolioVisibilities
} from '../lib/md05-experience.mjs';

test('md05 schemas validate extended career metadata and reject unsafe URLs or inverted dates', () => {
  const valid = extendedExperienceCreateSchema.parse({
    title: 'Lead Systems Engineer',
    company: 'Sasta Labs',
    employment_type: 'full_time',
    start_date: '2024-01-01',
    is_current: true,
    description: 'Architected platform services.',
    technologies: ['Node.js', 'MySQL'],
    responsibilities: ['Lead core backend team'],
    measurable_achievements: [{ metric: '99.98% uptime', outcome: 'Zero-downtime deploy', impact_area: 'Infra' }],
    certifications: [{ name: 'AWS SAA', issuer: 'Amazon', issued_date: '2025-06-15', credential_url: 'https://aws.amazon.com/verify/123' }],
    supporting_references: [{ name: 'Alex Morgan', role: 'VP Engineering', relationship: 'Manager', contact_note: 'Private internal' }],
    portfolio_visibility: 'preview_ready'
  });
  assert.equal(valid.employment_type, 'full_time');
  assert.ok(employmentTypes.includes('founder'));
  assert.ok(portfolioVisibilities.includes('draft_private'));

  assert.equal(extendedExperienceCreateSchema.safeParse({
    title: 'Inverted Role',
    company: 'Acme',
    start_date: '2025-05-01',
    end_date: '2024-01-01',
    is_current: false,
    description: 'Bad dates'
  }).success, false);

  assert.equal(extendedExperienceCreateSchema.safeParse({
    title: 'XSS Credential',
    company: 'Acme',
    start_date: '2025-01-01',
    description: 'Desc',
    certifications: [{ name: 'Cert', issuer: 'Issuer', credential_url: 'javascript:alert(1)' }]
  }).success, false);
});

test('md05 tenure calculation computes inclusive month counts accurately', () => {
  assert.equal(calculateMonthsTenure('2025-01-01', '2025-12-31', false), 12);
  assert.equal(calculateMonthsTenure('2026-05-01', '2026-05-15', false), 1);
  assert.equal(calculateMonthsTenure('2026-05-01', '2025-01-01', false), 0);
});

test('md05 CSV export neutralizes formula injection (CWE-1236) and formats JSON export', async () => {
  const mockRun = async () => [{
    id: 1,
    title: '=CMD|calc!A0',
    company: '+Evil Corp',
    start_date: '2025-01-01',
    end_date: '2025-06-01',
    is_current: 0,
    description: 'Work',
    highlights: JSON.stringify(['Built X']),
    technologies: JSON.stringify(['=SUM(A1)', 'Docker']),
    order: 0,
    employment_type: 'contract',
    responsibilities: JSON.stringify([]),
    measurable_achievements: JSON.stringify([]),
    certifications: JSON.stringify([]),
    supporting_references: JSON.stringify([]),
    portfolio_visibility: 'draft_private',
    preview_notes: '',
    profile_version: 1
  }];

  const csv = await exportExperienceData(1, 'csv', mockRun);
  assert.match(csv.body, /'=CMD\|calc!A0/);
  assert.match(csv.body, /'\+Evil Corp/);

  const jsonExp = await exportExperienceData(1, 'json', mockRun);
  const parsed = JSON.parse(jsonExp.body);
  assert.equal(parsed.count, 1);
  assert.equal(parsed.experiences[0].employment_type, 'contract');
});

test('md05 API route enforces admin auth, same-origin, read-only guard, rate limiting, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/experience-workspace/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /sameOrigin\(request\)/);
  assert.match(src, /assertWritable\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
});
