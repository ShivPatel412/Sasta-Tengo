const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.B4_APP_HOST || 'md02-b4-write';
const sessionCookie = process.env.B4_SESSION_COOKIE;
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
    await page.getByRole('heading', { name: 'CRM analytics & reports' }).waitFor();
    await page.getByText(/not collected or invoiced revenue/i).waitFor();
    await page.getByRole('heading', { name: 'CSV import & export' }).waitFor();
    console.log('PASS CRM analytics and CSV panels rendered with revenue disclaimer');

    // CSV import preview & confirmation flow in UI
    await page.getByLabel('Or paste CSV content').fill('title,category,estimated_value,currency\nUI CSV Lead,Analytics,33000,INR');
    await page.getByRole('button', { name: 'Preview import' }).click();
    const previewRegion = page.getByRole('region', { name: 'CSV import preview' });
    await previewRegion.waitFor();
    await previewRegion.getByLabel('I have reviewed the preview and confirm importing these records').check();
    await previewRegion.getByRole('button', { name: 'Confirm & import CSV' }).click();
    await page.getByText(/Imported 1 leads/).waitFor();
    console.log('PASS CSV preview, confirmation and import in Chromium UI');

    // Mobile & dark theme check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    await page.getByRole('heading', { name: 'CRM analytics & reports' }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, `Mobile overflow: ${overflow}`);

    assert.deepEqual(errors, []);
    console.log('PASS Batch 4 mobile dark-mode responsiveness and zero page errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
