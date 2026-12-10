import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMilestoneProgress,
  skillCreateSchema,
  syncDueGoalReminders
} from '../lib/md14-roadmap.mjs';

test('MD-14 milestone progress computes exact percentage cleanly', () => {
  assert.equal(calculateMilestoneProgress([]), null);
  assert.equal(calculateMilestoneProgress([{ is_completed: 1 }, { is_completed: 0 }, { is_completed: 1 }]), 67);
  assert.equal(calculateMilestoneProgress([{ is_completed: true }, { is_completed: true }]), 100);
});

test('MD-14 skill progression enforces target >= current level', () => {
  assert.throws(() => skillCreateSchema.parse({
    skill_name: 'CUDA',
    current_level: 8,
    target_level: 4
  }));
  const ok = skillCreateSchema.parse({ skill_name: 'CUDA', current_level: 4, target_level: 8 });
  assert.equal(ok.target_level, 8);
});

test('MD-14 syncDueGoalReminders queues idempotent internal notifications without external delivery', async () => {
  const inserted = [];
  const res = await syncDueGoalReminders(1, async (sql, params) => {
    if (sql.includes('FROM next_personal_goals')) return [{ id: 7, title: 'Ship V7 telemetry', remind_at: '2026-12-01' }];
    if (sql.includes('INSERT IGNORE INTO next_system_notifications')) {
      inserted.push(params[0]);
      return { affectedRows: 1 };
    }
    return [];
  });
  assert.equal(res.checked_due_goals, 1);
  assert.equal(res.notifications_recorded, 1);
  assert.equal(res.external_delivery_disabled, true);
  assert.equal(inserted.length, 1);
});
