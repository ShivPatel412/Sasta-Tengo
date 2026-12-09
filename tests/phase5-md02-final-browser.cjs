const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.FINAL_APP_HOST || 'md02-final-write';
const sessionCookie = process.env.FINAL_SESSION_COOKIE;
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
    const pageErrors = [];
    const failedResponses = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('response', res => {
      if (res.status() >= 500) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    // Test inert XSS payload rendering & full CRM navigation across Desktop (1440), Tablet (768), Mobile (390) in Light & Dark themes
    for (const [themeName] of [['light'], ['dark']]) {
      for (const [width, height, label] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
        await page.setViewportSize({ width, height });
        for (const route of ['crm', 'forms', 'appointments', 'contacts']) {
          await page.goto(`${base}/dashboard/${route}`);
          await page.locator('.workspace-main h1').waitFor();
          if (width === 1440 && route === 'crm') {
            await page.getByLabel('Dashboard theme').selectOption(themeName);
            await page.waitForFunction(t => document.documentElement.dataset.masterTheme === t, themeName);
            await page.getByText('<script>alert(1)</script>', { exact: true }).first().waitFor();
            await page.getByRole('heading', { name: 'CRM overview' }).waitFor();
            await page.getByRole('heading', { name: 'Sales pipeline' }).waitFor();
            await page.getByRole('heading', { name: 'Follow-up reminders' }).waitFor();
            await page.getByRole('heading', { name: 'Advanced CRM search' }).waitFor();
            await page.getByRole('heading', { name: 'CRM analytics & reports' }).waitFor();
            await page.getByRole('heading', { name: 'CSV import & export' }).waitFor();
            await page.getByRole('heading', { name: 'CRM notifications & email status' }).waitFor();
            await page.getByRole('heading', { name: 'WhatsApp CRM & consent controls' }).waitFor();
          }
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert(overflow <= 1, `${themeName} ${label} ${route} overflow: ${overflow}`);

          // Accessibility check: main landmark & h1 present
          const a11yOk = await page.evaluate(() => Boolean(document.querySelector('main#workspace-content') && document.querySelector('main h1')));
          assert.equal(a11yOk, true, `Missing landmark/h1 on ${route}`);
        }
        console.log(`PASS ${themeName} ${label} (${width}x${height}) across crm, forms, appointments, contacts`);
      }
    }

    // Verify Kanban toggle at desktop
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`${base}/dashboard/crm`);
    await page.getByRole('button', { name: 'Kanban board' }).click();
    await page.getByRole('region', { name: 'Sales pipeline Kanban board' }).waitFor();

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(failedResponses, []);
    console.log('PASS all Batch 5 Chromium acceptance scenarios with zero page/5xx errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
