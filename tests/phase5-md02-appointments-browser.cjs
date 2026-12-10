const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.APPT_APP_HOST || 'md02-06-write';
const sessionCookie = process.env.APPT_SESSION_COOKIE;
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

    await page.goto(`${base}/dashboard/appointments`);
    await page.getByRole('heading', { name: 'Appointment management' }).waitFor();

    // Create appointment in UI
    await page.getByRole('button', { name: '+ New appointment' }).click();
    const dialog = page.getByRole('dialog', { name: 'New appointment' });
    await dialog.getByLabel('Client name').fill('Browser Appt Client');
    await dialog.getByLabel('Client email').fill('browserappt@md02.invalid');
    await dialog.getByLabel('Client phone').fill('+919999000888');
    await dialog.getByLabel(/Date & time/).fill('2027-07-15T14:00');
    await dialog.getByLabel('Meeting location').fill('Studio Room');
    await dialog.getByLabel('Online meeting URL').fill('https://meet.example.invalid/browser');
    await dialog.getByRole('button', { name: 'Save appointment' }).click();
    await dialog.waitFor({ state: 'hidden' });

    await page.getByText('Browser Appt Client', { exact: true }).waitFor();
    console.log('PASS desktop appointment creation in list view');

    // Switch to Calendar view
    await page.getByRole('button', { name: 'Calendar view' }).click();
    await page.getByRole('grid', { name: 'Appointment calendar' }).waitFor();
    console.log('PASS calendar view rendering');

    // Switch back to List view, open detail and reschedule
    await page.getByRole('button', { name: 'List view' }).click();
    await page.getByRole('row', { name: /Browser Appt Client/ }).getByRole('button', { name: 'Manage' }).click();
    const detail = page.getByRole('dialog', { name: 'Browser Appt Client' });
    await detail.getByLabel(/New date & time/).fill('2027-07-16T16:30');
    await detail.getByRole('button', { name: 'Reschedule' }).click();
    await detail.getByText('appointment rescheduled').waitFor();
    await detail.getByRole('button', { name: 'Close' }).click();
    await detail.waitFor({ state: 'hidden' });
    console.log('PASS appointment rescheduling and history');

    // Mobile & dark theme overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    await page.getByRole('heading', { name: 'Appointment management' }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, `Mobile overflow: ${overflow}`);

    assert.deepEqual(errors, []);
    console.log('PASS mobile dark-mode appointment management with zero page errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
