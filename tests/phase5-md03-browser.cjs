const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'md03-write';
const sessionCookie = process.env.MD03_SESSION_COOKIE;
const base = 'https://localhost:3443';

const server = https.createServer(
  { key: fs.readFileSync('/certs/browser.key'), cert: fs.readFileSync('/certs/browser.crt') },
  (req, res) => {
    const upstream = http.request(
      { hostname: appHost, port: 3000, path: req.url, method: req.method, headers: req.headers },
      r => { res.writeHead(r.statusCode || 500, r.headers); r.pipe(res); }
    );
    upstream.on('error', e => { res.writeHead(502); res.end(e.message); });
    req.pipe(upstream);
  }
);

(async () => {
  assert.ok(sessionCookie, 'Session cookie required');
  await new Promise(resolve => server.listen(3443, resolve));
  const executablePath = cp.execFileSync('find', ['/ms-playwright', '-name', 'chrome', '-type', 'f', '-print', '-quit'], { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

  try {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 960 }
    });
    await context.addCookies([{ name: 'shiv_admin', value: sessionCookie, url: base, secure: true }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);

    const pageErrors = [];
    const serverErrors = [];
    let xssTriggered = false;
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('dialog', async d => { xssTriggered = true; await d.dismiss(); });
    page.on('response', res => { if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`); });

    // Open /dashboard/tasks and verify inert XSS rendering
    await page.goto(`${base}/dashboard/tasks`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md03-metrics');
    const bodyText = await page.textContent('body');
    assert.ok(bodyText.includes('Blocking architecture spec'), 'Expected seeded task visible');
    assert.equal(xssTriggered, false, 'XSS dialog must never trigger');

    // 3. Create new task in UI
    await page.click('button:has-text("New task")');
    await page.fill('dialog.md03-dialog input[required]', 'Browser E2E Task');
    await page.click('dialog.md03-dialog button[type="submit"]');
    await page.waitForSelector('button:has-text("Browser E2E Task")');

    // 4. Switch to Kanban board and move Browser E2E Task forward via keyboard-accessible button
    await page.click('[role="tab"]:has-text("Kanban board")');
    await page.waitForSelector('.md03-kanban');
    await page.click('button[aria-label="Move Browser E2E Task forward"]');
    await page.waitForTimeout(300);

    // 5. Switch through Calendar, Productivity analytics, Due reminders, and back to List view
    await page.click('[role="tab"]:has-text("Calendar")');
    await page.waitForSelector('.md03-calendar-grid');
    await page.click('[role="tab"]:has-text("Productivity analytics")');
    await page.waitForSelector('h3:has-text("Status Distribution")');
    await page.click('[role="tab"]:has-text("Due reminders")');
    await page.waitForSelector('h3:has-text("Overdue")');
    await page.click('[role="tab"]:has-text("List view")');
    await page.waitForSelector('.md03-task-row');

    // 6. Responsive & Light/Dark theme checks
    const viewports = [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']];
    const results = [];
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
        if (await themeBtn.count()) await themeBtn.click();
      }
      for (const [w, h, name] of viewports) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(150);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert.equal(overflow, false, `${theme}/${name} overflow detected`);
        results.push(`${theme}/${name}:ok`);
      }
    }

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(serverErrors.length, 0, `5xx errors: ${serverErrors.join('; ')}`);
    console.log(JSON.stringify({ status: 'PASS', results, pageErrors: 0, serverErrors: 0 }));
  } finally {
    await browser.close();
    server.close();
  }
})();
