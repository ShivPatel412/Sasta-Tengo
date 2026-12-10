import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const crmRoutes = [
  'app/api/admin/sales-leads/[[...path]]/route.js',
  'app/api/admin/crm-appointments/[[...path]]/route.js',
  'app/api/admin/crm-notes/[[...path]]/route.js',
  'app/api/admin/crm-reminders/[[...path]]/route.js',
  'app/api/admin/crm-search/route.js',
  'app/api/admin/crm-notifications/route.js',
  'app/api/admin/crm-whatsapp/route.js',
  'app/api/admin/crm-analytics/route.js',
  'app/api/admin/crm-csv/[[...path]]/route.js'
];

test('All MD-02 CRM routes enforce admin auth, private no-store caching, rate limiting, and mutation origin/writable gates', () => {
  for (const rel of crmRoutes) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.ok(src.includes('await admin()'), `${rel} missing admin()`);
    assert.ok(src.includes('rateLimit('), `${rel} missing rateLimit()`);
    assert.ok(src.includes('no-store'), `${rel} missing no-store Cache-Control`);
    if (/\bexport\s+async\s+function\s+(POST|PUT|PATCH|DELETE)\b/.test(src)) {
      assert.ok(src.includes('sameOrigin(request)'), `${rel} missing sameOrigin()`);
      if (!rel.includes('crm-notifications')) {
        assert.ok(src.includes('assertWritable()'), `${rel} missing assertWritable()`);
      }
    }
  }
});

test('Public v1 API never references private CRM notes, reminders, or sales leads tables', () => {
  const pub = fs.readFileSync(path.resolve('lib/public-api.mjs'), 'utf8');
  for (const tbl of ['next_crm_notes', 'next_crm_reminders', 'next_crm_leads', 'next_crm_appointment_events']) {
    assert.equal(pub.includes(tbl), false, `public-api.mjs must not reference ${tbl}`);
  }
});

test('Dashboard CRM UI components avoid unsafe HTML injection sinks', () => {
  for (const file of [
    'app/dashboard/[[...path]]/sales-leads.jsx',
    'app/dashboard/[[...path]]/sales-kanban.jsx',
    'app/dashboard/[[...path]]/appointments-crm.jsx',
    'app/dashboard/[[...path]]/crm-notes-timeline.jsx',
    'app/dashboard/[[...path]]/crm-automation.jsx',
    'app/dashboard/[[...path]]/crm-batch4.jsx'
  ]) {
    const src = fs.readFileSync(path.resolve(file), 'utf8');
    assert.equal(src.includes('dangerouslySetInnerHTML'), false, `${file} uses dangerouslySetInnerHTML`);
    assert.equal(src.includes('eval('), false, `${file} uses eval(`);
  }
});
