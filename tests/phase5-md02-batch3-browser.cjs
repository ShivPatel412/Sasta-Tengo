const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.B3_APP_HOST || 'md02-b3-write';
const sessionCookie = process.env.B3_SESSION_COOKIE;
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
    await page.getByRole('heading', { name: 'Follow-up reminders' }).waitFor();
    await page.getByRole('heading', { name: 'Advanced CRM search' }).waitFor();
    await page.getByRole('heading', { name: 'CRM notifications & email status' }).waitFor();
    await page.getByRole('heading', { name: 'WhatsApp CRM & consent controls' }).waitFor();

    // Preview notification dry-run
    await page.getByRole('button', { name: 'Preview contact email' }).click();
    await page.getByRole('region', { name: 'Synthetic notification preview' }).waitFor();
    console.log('PASS synthetic notification preview in CRM UI');

    // Create reminder in UI
    await page.getByLabel('Select target').selectOption({ index: 1 });
    await page.getByLabel('Reminder title').fill('Browser Reminder Task');
    await page.getByLabel('Due date & time (IST)').fill('2027-09-01T11:00');
    await page.getByRole('button', { name: 'Add reminder' }).click();
    await page.getByText('Browser Reminder Task').waitFor();
    console.log('PASS follow-up reminder creation in UI');

    // Mobile & dark theme check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    await page.getByRole('heading', { name: 'Follow-up reminders' }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, `Mobile overflow: ${overflow}`);

    assert.deepEqual(errors, []);
    console.log('PASS Batch 3 mobile dark-mode responsiveness and zero page errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
