import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFinancialSummary,
  exportBusinessLedgerCsv,
  ledgerCreateSchema
} from '../lib/md13-business.mjs';

test('MD-13 ledger validation rejects negative or unsupported currency and keeps exact 2-decimal amounts', () => {
  const ok = ledgerCreateSchema.parse({
    entry_type: 'revenue',
    title: 'Client retainer',
    amount: '15000.5',
    currency: 'inr',
    payment_status: 'paid',
    entry_date: '2026-12-09'
  });
  assert.equal(ok.amount, '15000.50');
  assert.equal(ok.currency, 'INR');

  assert.throws(() => ledgerCreateSchema.parse({
    entry_type: 'expense',
    title: 'Bad cur',
    amount: 100,
    currency: 'XXX',
    entry_date: '2026-12-09'
  }));
});

test('MD-13 computeFinancialSummary keeps collected revenue separate from pipeline estimates per currency', () => {
  const fin = computeFinancialSummary(
    [
      { entry_type: 'revenue', amount: '1000.10', currency: 'INR', payment_status: 'paid' },
      { entry_type: 'revenue', amount: '500.00', currency: 'INR', payment_status: 'invoiced' },
      { entry_type: 'expense', amount: '250.05', currency: 'INR', payment_status: 'paid' },
      { entry_type: 'revenue', amount: '200.00', currency: 'USD', payment_status: 'paid' }
    ],
    [
      { stage: 'qualified', estimated_value: '99999.00', currency: 'INR' },
      { stage: 'lost', estimated_value: '5000.00', currency: 'INR' }
    ]
  );

  assert.equal(fin.pipeline_estimates_excluded_from_revenue, true);
  assert.equal(fin.currencies.INR.collected_revenue, '1000.10');
  assert.equal(fin.currencies.INR.pending_revenue, '500.00');
  assert.equal(fin.currencies.INR.expenses, '250.05');
  assert.equal(fin.currencies.INR.net_actual, '750.05');
  assert.equal(fin.currencies.INR.pipeline_estimate_unverified, '99999.00');
  assert.equal(fin.currencies.USD.collected_revenue, '200.00');
});

test('MD-13 CSV report neutralizes formula injection (CWE-1236)', async () => {
  const res = await exportBusinessLedgerCsv(1, async () => ([
    { id: 1, business_name: '=CMD()', entry_type: 'revenue', title: '+SUM(A1)', category: 'saas', amount: '100.00', currency: 'USD', payment_status: 'paid', entry_date: '2026-12-09', reference: '' }
  ]));
  assert.match(res.csv, /"'=CMD\(\)"|'=CMD\(\)/);
  assert.match(res.csv, /'\+SUM\(A1\)/);
});
