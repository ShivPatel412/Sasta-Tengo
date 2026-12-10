const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.KANBAN_APP_HOST || 'md02-07-write';
const sessionCookie = process.env.KANBAN_SESSION_COOKIE;
assert.ok(sessionCookie, 'Session cookie required');

const server = https.createServer(
  { key: fs.readFileSync('/cert/key'), cert: fs.readFileSync('/cert/crt') },
  (req, res) => {
    const upstream = http.request(
      { hostname: appHost, port: 3000, path: req.url, method: req.method, headers: req.headers },
      r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }
    );
    upstream.on('error', () => { res.writeHead(503); res.end(); });
    req.pipe(upstream);
  }
);

const base = 'https://localhost:3443';

(async () => {
  await new Promise(resolve => server.listen(3443, resolve));
  const executablePath = cp.execFileSync('find', ['/ms-playwright', '-name', 'chrome', '-type', 'f', '-print', '-quit'], { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 960 } });
    await context.addCookies([{ name: 'shiv_admin', value: sessionCookie, url: base, secure: true }]);
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(`${base}/dashboard/crm`);
    await page.getByRole('button', { name: 'Kanban board' }).click();
    await page.getByRole('region', { name: 'Sales pipeline Kanban board' }).waitFor();

    // Verify all 8 columns exist
    for (const label of ['New column', 'Contacted column', 'Qualified column', 'Proposal sent column', 'Negotiation column', 'Won column', 'Lost column', 'On hold column']) {
      await page.getByRole('region', { name: label }).waitFor();
    }
    console.log('PASS 8 Kanban pipeline columns rendered');

    // Verify grouped currency totals in New column
    const newCol = page.getByRole('region', { name: 'New column' });
    await newCol.locator('.sales-kanban-col-values').getByText('INR 50000.00').waitFor();
    await newCol.locator('.sales-kanban-col-values').getByText('USD 2500.00').waitFor();

    // Keyboard stage move button (Move ... right -> Contacted)
    await page.getByRole('button', { name: 'Move Alpha Deal right' }).click();
    const contactedCol = page.getByRole('region', { name: 'Contacted column' });
    await contactedCol.getByRole('button', { name: 'Alpha Deal', exact: true }).waitFor();

    // Alternative stage selection menu -> Qualified
    const stageSelect = page.getByLabel('Move Alpha Deal to stage');
    await stageSelect.selectOption('qualified');
    const qualifiedCol = page.getByRole('region', { name: 'Qualified column' });
    await qualifiedCol.getByRole('button', { name: 'Alpha Deal', exact: true }).waitFor();
    await page.waitForFunction(() => {
      const sel = document.querySelector('select[aria-label="Move Alpha Deal to stage"]');
      return sel && !sel.disabled && sel.value === 'qualified';
    });
    console.log('PASS keyboard stage move, select menu move, and currency grouping');

    // Failed update recovery: cause stale version externally via API, then move card in UI
    await page.evaluate(async () => {
      const list = await fetch('/api/admin/sales-leads?search=Alpha').then(r => r.json());
      const lead = list.data[0];
      const res = await fetch(`/api/admin/sales-leads/${lead.id}/stage`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: 'proposal_sent', version: Number(lead.version) })
      });
      if (!res.ok) throw new Error('External stage update failed: ' + res.status);
    });

    await page.getByLabel('Move Alpha Deal to stage').selectOption('won');
    await page.getByRole('alert').getByText(/Lead changed/).waitFor();
    // Verify reverted back to Qualified column in UI before reload
    await qualifiedCol.getByRole('button', { name: 'Alpha Deal', exact: true }).waitFor();
    // Click Reload board to sync to Proposal sent
    await page.getByRole('button', { name: 'Reload board' }).click();
    await page.getByRole('region', { name: 'Proposal sent column' }).getByRole('button', { name: 'Alpha Deal', exact: true }).waitFor();
    console.log('PASS optimistic conflict revert and Reload board recovery');

    // Quick lead edit from Kanban card
    await page.getByRole('button', { name: 'Quick edit Alpha Deal' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit sales lead' });
    await dialog.getByLabel('Lead title').fill('Alpha Deal Edited');
    await dialog.getByRole('button', { name: 'Save lead' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Alpha Deal Edited', exact: true }).waitFor();
    console.log('PASS quick edit from Kanban card');

    // Legacy inquiry board preserved below
    await page.getByRole('region', { name: 'Kanban board' }).waitFor();

    // Mobile & dark mode horizontal scroll safety
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 1) {
      console.log(await page.evaluate(() => ({
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        wide: [...document.querySelectorAll('*')].filter(el => el.scrollWidth > 500 || el.getBoundingClientRect().right > 500).map(el => [el.tagName, el.className, el.scrollWidth, el.clientWidth, Math.round(el.getBoundingClientRect().right), getComputedStyle(el).overflowX])
      })));
    }
    assert(overflow <= 1, `Mobile overflow: ${overflow}`);

    assert.deepEqual(errors, []);
    console.log('PASS mobile dark-mode Kanban scrolling and legacy board preservation');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
