import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  computeNextOccurrenceDate,
  hasDependencyCycle,
  manualTimeSchema,
  md03CreateSchema,
  md03TaskStages,
  recurrenceRuleSchema,
  savedFilterSchema
} from '../lib/md03-tasks.mjs';

test('md03 task schemas validate rich fields and reject invalid date windows or tags', () => {
  const valid = md03CreateSchema.parse({
    title: 'Implement MD-03',
    status: 'on_hold',
    priority: 'high',
    category: 'Engineering',
    tags: ['phase5', 'phase5', 'tasks'],
    start_date: '2026-12-01',
    due_date: '2026-12-10',
    estimated_minutes: 90,
    recurrence_rule: { frequency: 'weekly', interval: 2 }
  });
  assert.equal(valid.status, 'on_hold');
  assert.ok(md03TaskStages.includes('on_hold'));

  assert.equal(md03CreateSchema.safeParse({
    title: 'Inverted dates',
    start_date: '2026-12-15',
    due_date: '2026-12-01'
  }).success, false);

  assert.equal(md03CreateSchema.safeParse({
    title: 'Bad stage',
    status: 'published'
  }).success, false);

  assert.equal(md03CreateSchema.safeParse({
    title: 'Bad UUID',
    lead_id: 'not-a-uuid'
  }).success, false);

  assert.equal(manualTimeSchema.safeParse({ duration_minutes: 0 }).success, false);
  assert.equal(manualTimeSchema.safeParse({ duration_minutes: 45, notes: 'Deep work' }).success, true);
  assert.equal(recurrenceRuleSchema.safeParse({ frequency: 'yearly', interval: 1 }).success, false);
  assert.equal(savedFilterSchema.safeParse({ name: 'High Overdue', filters: { priority: 'high', overdue_only: true } }).success, true);
});

test('md03 dependency cycle detector catches self loops, direct loops, and transitive DAG cycles', () => {
  const edges = [
    { task_id: '2', depends_on_task_id: '1' },
    { task_id: '3', depends_on_task_id: '2' }
  ];
  assert.equal(hasDependencyCycle(edges, '1', '1'), true);
  assert.equal(hasDependencyCycle(edges, '1', '2'), true);
  assert.equal(hasDependencyCycle(edges, '1', '3'), true);
  assert.equal(hasDependencyCycle(edges, '4', '3'), false);
});

test('md03 recurrence occurrence date advances cleanly across daily, weekly, and month boundaries', () => {
  assert.equal(computeNextOccurrenceDate('2026-12-09', { frequency: 'daily', interval: 3 }), '2026-12-12');
  assert.equal(computeNextOccurrenceDate('2026-12-09', { frequency: 'weekly', interval: 2 }), '2026-12-23');
  assert.equal(computeNextOccurrenceDate('2026-01-31', { frequency: 'monthly', interval: 1 }), '2026-02-28');
});

test('md03 API route enforces admin auth, same-origin, read-only guard, rate limiting, and no-store caching', async () => {
  const routeSrc = await readFile(new URL('../app/api/admin/tasks-v2/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(routeSrc, /await admin\(\)/);
  assert.match(routeSrc, /sameOrigin\(request\)/);
  assert.match(routeSrc, /assertWritable\(\)/);
  assert.match(routeSrc, /rateLimit\(/);
  assert.match(routeSrc, /Cache-Control.*private, no-store/);
});
