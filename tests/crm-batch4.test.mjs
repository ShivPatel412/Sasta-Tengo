import test from 'node:test';
import assert from 'node:assert/strict';

import { crmAnalytics } from '../lib/crm-analytics.mjs';
import { sanitizeCsvCell, buildCsv, parseCsvText, processCrmCsvImport, csvMaxRows } from '../lib/crm-csv.mjs';
import { rateLimitBudget } from '../lib/rate-limit.mjs';

test('CRM analytics rejects invalid date ranges and labels estimated deal values separately from revenue', async () => {
  await assert.rejects(crmAnalytics(new URL('http://localhost/?from=2026-02-30'), assert.fail), /valid date range/);
  await assert.rejects(crmAnalytics(new URL('http://localhost/?from=2026-12-10&to=2026-12-01'), assert.fail), /valid date range/);

  let call = 0;
  const responses = [
    [{ stage: 'won', total: 2 }, { stage: 'lost', total: 1 }, { stage: 'new', total: 3 }],
    [
      { currency: 'INR', stage: 'won', estimated_value: '100000.00', valued_leads: 2 },
      { currency: 'INR', stage: 'new', estimated_value: '50000.00', valued_leads: 2 }
    ],
    [{ total_submissions: 10, converted_submissions: 4, total_leads: 6 }],
    [{ source_type: 'contacts', lead_count: 4, won_count: 2 }, { source_type: 'manual', lead_count: 2, won_count: 0 }],
    [{ status: 'confirmed', total: 3 }, { status: 'completed', total: 2 }],
    [{ meeting_type: 'video', total: 5 }],
    [{ day: '2026-12-09', submission_kind: 'contact', total: 4 }]
  ];
  const run = async () => responses[call++];

  const result = await crmAnalytics(new URL('http://localhost/?from=2026-12-01&to=2026-12-09'), run);
  assert.match(result.revenue_disclaimer, /not collected/i);
  assert.equal(result.leads.total, 6);
  assert.equal(result.leads.win_rate_percent, 66.7);
  assert.equal(result.conversion.submission_to_lead_percent, 40);
  assert.equal(result.estimated_deal_values[0].won_estimated, '100000.00');
  assert.equal(result.estimated_deal_values[0].active_estimated, '50000.00');
  assert.equal(result.appointments.total, 5);
});

test('CSV export neutralizes spreadsheet formula injection (CWE-1236)', () => {
  for (const payload of ['=CMD|"/C calc"!A0', '+1+1', '-1+1', '@SUM(1+1)', '\t=1', ' =HYPERLINK("x")']) {
    const escaped = sanitizeCsvCell(payload);
    assert.ok(escaped.startsWith("'") || escaped.startsWith("\"'"), `Expected neutralized prefix for ${payload}, got ${escaped}`);
  }
  const csv = buildCsv(['name', 'note'], [{ name: '=EVIL()', note: 'Normal, "quoted"' }]);
  assert.ok(csv.includes("'=EVIL()"));
  assert.ok(csv.includes('"Normal, ""quoted"""'));
});

test('CSV parser enforces size, empty, malformed quote, and max row limits', () => {
  assert.throws(() => parseCsvText(''), /empty/);
  assert.throws(() => parseCsvText('a,b\n"unclosed'), /unclosed quote/);
  const tooMany = ['title', ...Array.from({ length: csvMaxRows + 1 }, (_, i) => `Lead ${i}`)].join('\n');
  assert.throws(() => parseCsvText(tooMany), /limit of 500 records/);
});

test('CSV import requires explicit confirmation and detects duplicates & invalid rows', async () => {
  const csvText = 'deal_name,category,estimated_value,currency\nExisting Deal,Web,10000,INR\nBad Deal,Web,-50,ZZZ\nFresh Deal,SaaS,25000,USD';
  const run = async sql => sql.includes('next_crm_leads') ? [{ title_key: 'existing deal' }] : [];

  const preview = await processCrmCsvImport({
    entity: 'leads',
    csvText,
    mapping: { title: 'deal_name' },
    mode: 'preview'
  }, { id: 1 }, { run });

  assert.equal(preview.totalRows, 3);
  assert.equal(preview.validCount, 2);
  assert.equal(preview.invalidCount, 1);
  assert.equal(preview.duplicateCount, 1);

  await assert.rejects(
    processCrmCsvImport({
      entity: 'leads',
      csvText,
      mapping: { title: 'deal_name' },
      mode: 'commit',
      confirmImport: false,
      skipInvalid: true
    }, { id: 1 }, { run }),
    /Explicit import confirmation/
  );
});

test('Batch 4 rate limits are configured', () => {
  assert.equal(rateLimitBudget('crm-analytics'), 120);
  assert.equal(rateLimitBudget('crm-csv'), 30);
});
