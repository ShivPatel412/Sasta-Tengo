const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'md04-write';
const sessionCookie = process.env.MD04_SESSION_COOKIE;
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
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 960 } });
    await context.addCookies([{ name: 'shiv_admin', value: sessionCookie, url: base, secure: true }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);

    const pageErrors = [];
    const serverErrors = [];
    let xssTriggered = false;
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('dialog', async d => { xssTriggered = true; await d.dismiss(); });
    page.on('response', res => { if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`); });

    await page.goto(`${base}/dashboard/projects`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md04-metrics');
    const txt = await page.textContent('body');
    assert.ok(txt.includes('Public App v2 Workspace'), 'Workspace card visible');
    assert.ok(txt.includes('Secret Stealth Kernel'), 'Private workspace card visible');
    assert.equal(xssTriggered, false, 'XSS must remain inert');

    // Open workspace detail modal and navigate tabs
    await page.click('button:has-text("Open Workspace")');
    await page.waitForSelector('dialog.md04-dialog');
    await page.click('[role="tab"]:has-text("Phases, Milestones & Tasks")');
    await page.waitForSelector('h3:has-text("Milestones")');
    await page.click('[role="tab"]:has-text("GitHub, Media & Readiness")');
    await page.waitForSelector('h3:has-text("Media & Cover Preservation")');
    await page.click('[role="tab"]:has-text("Analytics & History")');
    await page.waitForSelector('h3:has-text("Project Audit History")');
    await page.click('dialog.md04-dialog button:has-text("Close")');

    // Viewport & theme checks
    const results = [];
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
        if (await themeBtn.count()) await themeBtn.click();
      }
      for (const [w, h, name] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(150);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert.equal(overflow, false, `${theme}/${name} overflow on /dashboard/projects`);
        results.push(`${theme}/${name}:ok`);
      }
    }

    assert.equal(pageErrors.length, 0);
    assert.equal(serverErrors.length, 0);
    console.log(JSON.stringify({ status: 'PASS', results, pageErrors: 0, serverErrors: 0 }));
  } finally {
    await browser.close();
    server.close();
  }
})();
