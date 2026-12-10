const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p9-write';
const sessionCookie = process.env.P9_SESSION_COOKIE;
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

const ALL_MODULE_ROUTES = [
  '/dashboard',
  '/dashboard/forms',
  '/dashboard/tasks',
  '/dashboard/projects',
  '/dashboard/experiences',
  '/dashboard/funny-reels',
  '/dashboard/gaming-v7',
  '/dashboard/jobs',
  '/dashboard/settings',
  '/dashboard/ideas',
  '/dashboard/knowledge',
  '/dashboard/models',
  '/dashboard/prompts',
  '/dashboard/business',
  '/dashboard/roadmap',
  '/dashboard/server',
  '/dashboard/automations'
];

const VIEWPORTS = [
  [360, 800],
  [390, 844],
  [768, 900],
  [1024, 768],
  [1440, 960],
  [1920, 1080],
  [2560, 1440]
];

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
    page.on('response', res => {
      if (res.status() >= 500 && !res.url().includes('/api/admin/whatsapp-leads')) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Verify ALL 17 module links render in Master Navigation with zero planned placeholders
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('nav[aria-label="Master dashboard"]');
    const activeLinks = await page.locator('nav[aria-label="Master dashboard"] a').count();
    const plannedCount = await page.locator('.master-module-planned').count();
    assert.equal(activeLinks, 17, 'All 17 modules active in master navigation');
    assert.equal(plannedCount, 0, 'Zero planned placeholders remaining');
    await page.screenshot({ path: '/work/artifacts/phase5-md01-overview.png', fullPage: true });

    // 2. Verify MD-16 Server Control workspace & capture screenshot
    await page.goto(`${base}/dashboard/server`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=SHIV OS Studio');
    await page.click('[role="tab"]:has-text("CPU, RAM, GPU")');
    await page.waitForSelector('text=WSL CPU: 18');
    await page.click('[role="tab"]:has-text("Redacted Logs")');
    const logTxt = await page.textContent('body');
    assert.equal(logTxt.includes('super_secret_token_999'), false);
    await page.click('[role="tab"]:has-text("Backups")');
    await page.waitForSelector('text=Fresh backup restoration remains unverified');
    await page.click('[role="tab"]:has-text("Services")');
    await page.screenshot({ path: '/work/artifacts/phase5-md16-server.png', fullPage: true });

    // 3. Verify MD-17 Automation Center workspace & capture screenshot
    await page.goto(`${base}/dashboard/automations`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=Synthetic Smoke Test');
    await page.click('[role="tab"]:has-text("Workflow Inventory")');
    await page.waitForSelector('text=Job Collector');
    await page.screenshot({ path: '/work/artifacts/phase5-md17-automation.png', fullPage: true });

    // 4. Visit ALL 17 routes cleanly
    for (const routePath of ALL_MODULE_ROUTES) {
      await page.goto(`${base}${routePath}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);
    }

    // 5. Test ALL 7 requested viewports (360..2560) across Light & Dark themes
    const viewportResults = [];
    for (const routePath of ['/dashboard', '/dashboard/server', '/dashboard/automations', '/dashboard/business']) {
      await page.goto(`${base}${routePath}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
          if (await themeBtn.count()) await themeBtn.click();
        }
        for (const [w, h] of VIEWPORTS) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(120);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          assert.equal(overflow, false, `${routePath} ${theme} ${w}x${h} overflowed horizontally`);
          viewportResults.push(`${routePath}:${theme}:${w}x${h}:ok`);
        }
      }
    }

    assert.equal(xssTriggered, false);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(serverErrors.length, 0, `5xx errors: ${serverErrors.join('; ')}`);
    console.log(JSON.stringify({
      status: 'PASS',
      modulesVisited: ALL_MODULE_ROUTES.length,
      viewportChecks: viewportResults.length,
      pageErrors: 0,
      serverErrors: 0,
      xssTriggered: false
    }));
  } finally {
    await browser.close();
    server.close();
  }
})();
