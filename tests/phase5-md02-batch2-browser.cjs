const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.B2_APP_HOST || 'md02-b2-write';
const sessionCookie = process.env.B2_SESSION_COOKIE;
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

    // 1. Lead notes & timeline
    await page.goto(`${base}/dashboard/crm`);
    await page.getByRole('button', { name: 'Seeded Lead', exact: true }).click();
    const leadDialog = page.getByRole('dialog', { name: 'Seeded Lead' });
    await leadDialog.getByLabel('Add private note').fill('Browser lead private note');
    await leadDialog.getByRole('button', { name: 'Add private note' }).click();
    await leadDialog.getByText('Browser lead private note').waitFor();
    await leadDialog.getByRole('button', { name: 'Edit note' }).first().click();
    await leadDialog.getByLabel('Edit private note').fill('Browser lead private note edited');
    await leadDialog.getByRole('button', { name: 'Save note' }).click();
    await leadDialog.getByText('Browser lead private note edited').waitFor();
    await leadDialog.getByLabel('Filter timeline activity').selectOption('system');
    await leadDialog.getByText('lead created').waitFor();
    await leadDialog.getByRole('button', { name: 'Close' }).click();
    await leadDialog.waitFor({ state: 'hidden' });
    console.log('PASS lead private notes create, edit and timeline filter');

    // 2. Appointment notes & timeline
    await page.goto(`${base}/dashboard/appointments`);
    await page.getByRole('tab', { name: 'All records' }).click();
    await page.getByRole('row', { name: /Seeded Appt/ }).getByRole('button', { name: 'Manage' }).click();
    const apptDialog = page.getByRole('dialog', { name: 'Seeded Appt' });
    await apptDialog.getByLabel('Add private note').fill('Browser appointment note');
    await apptDialog.getByRole('button', { name: 'Add private note' }).click();
    await apptDialog.getByText('Browser appointment note').waitFor();
    await apptDialog.getByRole('button', { name: 'Close' }).click();
    console.log('PASS appointment private notes');

    // 3. Contact notes & timeline
    await page.goto(`${base}/dashboard/contacts`);
    await page.getByRole('button', { name: 'Seeded Contact', exact: true }).click();
    const contactDialog = page.getByRole('dialog');
    await contactDialog.getByLabel('Add private note').fill('Browser contact note');
    await contactDialog.getByRole('button', { name: 'Add private note' }).click();
    await contactDialog.getByText('Browser contact note').waitFor();
    await contactDialog.getByRole('button', { name: 'Close editor' }).click();
    console.log('PASS contact private notes');

    // 4. Mobile & dark mode check across crm, appointments, contacts
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    for (const p of ['crm', 'appointments', 'contacts']) {
      await page.goto(`${base}/dashboard/${p}`);
      await page.locator('.workspace-main h1').waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(overflow <= 1, `${p} mobile overflow: ${overflow}`);
    }

    assert.deepEqual(errors, []);
    console.log('PASS Batch 2 mobile dark-mode responsiveness and zero page errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
