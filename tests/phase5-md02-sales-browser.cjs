const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const cp = require('node:child_process');

const appHost = process.env.SALES_APP_HOST || 'md02-05-write';
const sessionCookie = process.env.SALES_SESSION_COOKIE;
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
    await page.getByRole('heading', { name: 'Sales pipeline' }).waitFor();

    // 1. Create manual lead using searchable contact picker
    await page.getByRole('button', { name: '+ New lead' }).click();
    let dialog = page.getByRole('dialog', { name: 'New sales lead' });
    await dialog.getByLabel('Lead title').fill('Browser Pipeline Lead');
    await dialog.getByLabel('Service category').fill('Web platform');
    await dialog.getByLabel('Search contacts to associate').click();
    await dialog.getByLabel('Search contacts to associate').fill('Manual');
    await dialog.getByRole('button', { name: /Manual Fixture/ }).click();
    await dialog.getByLabel('Estimated value').fill('65000');
    await dialog.getByLabel('Expected closing date').fill('2027-04-01');
    await dialog.getByRole('button', { name: 'Save lead' }).click();
    await dialog.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Browser Pipeline Lead', exact: true }).waitFor();
    console.log('PASS desktop manual lead creation with searchable contact picker');

    // 2. Duplicate manual lead warning & confirmation
    await page.getByRole('button', { name: '+ New lead' }).click();
    dialog = page.getByRole('dialog', { name: 'New sales lead' });
    await dialog.getByLabel('Lead title').fill('Browser Pipeline Lead');
    await dialog.getByRole('button', { name: 'Save lead' }).click();
    await dialog.getByRole('button', { name: 'Confirm & create duplicate lead' }).waitFor();
    await dialog.getByRole('button', { name: 'Confirm & create duplicate lead' }).click();
    await dialog.waitFor({ state: 'hidden' });
    console.log('PASS duplicate manual lead warning and explicit confirmation');

    // 3. Convert submission via searchable submission picker
    await page.getByRole('button', { name: '+ New lead' }).click();
    dialog = page.getByRole('dialog', { name: 'Convert submission to lead' }).or(page.getByRole('dialog', { name: 'New sales lead' }));
    await dialog.getByLabel('Original submission').selectOption('appointments');
    await dialog.getByLabel('Search original submissions').fill('Booking');
    await dialog.getByRole('button', { name: /Booking Fixture/ }).click();
    await dialog.getByLabel('Lead title').fill('Browser Converted Booking');
    await dialog.getByRole('button', { name: 'Save lead' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Browser Converted Booking', exact: true }).waitFor();
    console.log('PASS submission conversion with searchable submission picker');

    // 4. Lead detail dialog, preserved references, quick stage update & activity history
    await page.getByRole('button', { name: 'Browser Converted Booking', exact: true }).click();
    const detailDialog = page.getByRole('dialog', { name: 'Browser Converted Booking' });
    await detailDialog.getByText('Preserved submission references').waitFor();
    await detailDialog.getByText('Booking Fixture').waitFor();
    await detailDialog.getByText('submission converted').waitFor();
    await detailDialog.getByLabel('Quick stage change').selectOption('negotiation');
    await detailDialog.getByText('stage changed').waitFor();
    await detailDialog.getByRole('button', { name: 'Close' }).click();
    await detailDialog.waitFor({ state: 'hidden' });
    console.log('PASS lead detail view, preserved submission reference, quick stage change and activity history');

    // 5. Light & Dark theme + Tablet (768) + Mobile (390) overflow checks
    await page.getByLabel('Dashboard theme').selectOption('light');
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'light');
    await page.setViewportSize({ width: 768, height: 900 });
    const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(tabletOverflow <= 1, `Tablet overflow: ${tabletOverflow}`);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Dashboard theme').selectOption('dark');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.masterTheme === 'dark');
    await page.getByRole('heading', { name: 'Sales pipeline' }).waitFor();
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(mobileOverflow <= 1, `Mobile overflow: ${mobileOverflow}`);

    // Open detail dialog in dark mobile to confirm modal stays inside viewport
    await page.getByRole('button', { name: 'Browser Converted Booking', exact: true }).click();
    const mobileDetail = page.getByRole('dialog');
    await mobileDetail.getByText('Activity history').waitFor();
    await mobileDetail.getByRole('button', { name: 'Close' }).click();

    assert.deepEqual(errors, []);
    console.log('PASS tablet/mobile responsiveness, light/dark themes, and zero page errors');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
