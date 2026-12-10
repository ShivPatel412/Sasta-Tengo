import test from 'node:test';
import assert from 'node:assert/strict';

import { listKanbanLeads, sumCurrencyValues } from '../lib/crm-sales-leads.mjs';

test('sumCurrencyValues groups totals by currency without floating point drift', () => {
  const result = sumCurrencyValues([
    { currency: 'INR', estimated_value: '45000.10' },
    { currency: 'INR', estimated_value: '12500.20' },
    { currency: 'USD', estimated_value: '999.99' },
    { currency: 'USD', estimated_value: '0.01' },
    { currency: 'EUR', estimated_value: null }
  ]);
  assert.deepEqual(result, [
    { currency: 'INR', estimated_value: '57500.30' },
    { currency: 'USD', estimated_value: '1000.00' }
  ]);
});

test('listKanbanLeads reports hasMore accurately and parameterizes filters', async () => {
  const calls = [];
  const run = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('COUNT(*)')) return [{ total: 501 }];
    return Array.from({ length: 500 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      title: `Lead ${i}`,
      stage: 'new',
      priority: 'normal',
      currency: 'INR',
      version: 1
    }));
  };

  const res = await listKanbanLeads(new URL('http://localhost/?search=Web&priority=high'), run);
  assert.equal(res.data.length, 500);
  assert.equal(res.count, 501);
  assert.equal(res.hasMore, true);
  assert.ok(calls.every(c => c.values.includes('Web') && c.values.includes('high')));
});
