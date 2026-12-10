import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildIntegrationStatus,
  exportScopes,
  getMasterSettings,
  settingsUpdateSchema
} from '../lib/md09-settings.mjs';

test('md09 settings schema validates timezone, currency, quiet hours, density, and theme modes', () => {
  const valid = settingsUpdateSchema.parse({
    display_title: 'Principal Systems Architect',
    bio_note: 'Private personal OS profile.',
    theme_mode: 'dark',
    density: 'compact',
    reduced_motion: true,
    timezone: 'Asia/Kolkata',
    date_format: 'YYYY-MM-DD',
    currency: 'INR',
    language: 'en-IN',
    hidden_modules: ['gaming-v7'],
    notification_categories: ['crm', 'tasks', 'jobs'],
    min_severity: 'warning',
    quiet_hours_start: '23:00',
    quiet_hours_end: '07:30'
  });
  assert.equal(valid.theme_mode, 'dark');
  assert.equal(valid.density, 'compact');

  assert.equal(settingsUpdateSchema.safeParse({ timezone: 'Mars/Olympus' }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ currency: 'BTC' }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ quiet_hours_start: '25:99' }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ hidden_modules: ['settings'] }).success, false);
  assert.ok(exportScopes.includes('jobs'));
});

test('md09 integration readout and settings never expose raw API keys or database secrets', async () => {
  const secretKey = 'super-secret-token-never-expose-'.repeat(2);
  const env = {
    PROJECT_GITHUB_OWNER: 'shivpatel',
    PROJECT_AUTOMATION_KEY: secretKey,
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_SECRET_KEY: secretKey,
    STUDIO_N8N_WEBHOOK_KEY: secretKey,
    MAIL_DELIVERY_ENABLED: '0',
    MIGRATION_READ_ONLY: '1',
    DB_PASSWORD: 'db-password-never-expose'
  };
  const status = buildIntegrationStatus(env);
  assert.equal(status.github, true);
  assert.equal(status.jobHunter, true);
  assert.equal(status.gaming, true);
  assert.equal(status.mailDelivery, 'Disabled (Safe Mode)');
  assert.ok(!JSON.stringify(status).includes(secretKey));

  const full = await getMasterSettings(
    { id: 1, name: 'Shiv Patel', email: 'admin@example.test' },
    { run: async () => [], env, token: null }
  );
  assert.equal(full.system_info.read_only, true);
  assert.equal(full.system_info.mail_delivery_enabled, false);
  assert.ok(!JSON.stringify(full).includes('db-password-never-expose'));
  assert.ok(!JSON.stringify(full).includes(secretKey));
});

test('md09 API route enforces admin auth, same-origin, read-only guard, rate limit, and no-store', async () => {
  const src = await readFile(new URL('../app/api/admin/master-settings/[[...path]]/route.js', import.meta.url), 'utf8');
  assert.match(src, /await admin\(\)/);
  assert.match(src, /sameOrigin\(request\)/);
  assert.match(src, /assertWritable\(\)/);
  assert.match(src, /rateLimit\(/);
  assert.match(src, /Cache-Control.*private, no-store/);
});
