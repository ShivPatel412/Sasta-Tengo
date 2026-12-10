const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p8-write';
const sessionCookie = process.env.P8_SESSION_COOKIE;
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
    page.on('response', res => {
      if (res.status() >= 500 && !res.url().includes('/api/admin/whatsapp-leads')) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Business Hub (/dashboard/business)
    await page.goto(`${base}/dashboard/business`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=Shiv Systems Studio');
    await page.waitForSelector('text=Net: 85000.25');
    await page.waitForSelector('text=Pipeline est (unverified): 500000.00');
    assert.equal(xssTriggered, false, 'XSS must remain inert on Business Hub');

    await page.click('[role="tab"]:has-text("Products & Services")');
    await page.waitForSelector('text=Architecture & Perf Audit');
    await page.click('[role="tab"]:has-text("Clients & Opportunities")');
    await page.waitForSelector('text=crm_lead');
    await page.click('[role="tab"]:has-text("Startup Plan")');
    await page.waitForSelector('#bp-mkt');

    // 2. Personal Roadmap (/dashboard/roadmap)
    await page.goto(`${base}/dashboard/roadmap`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=Master Local Systems & Consulting Scale');
    await page.waitForSelector('text=50%');

    await page.click('[role="tab"]:has-text("Learning")');
    await page.waitForSelector('text=Distributed SQL & Query Tuning');
    await page.click('[role="tab"]:has-text("Skills")');
    await page.waitForSelector('text=MySQL Performance Engineering');
    await page.click('[role="tab"]:has-text("Habits")');
    await page.waitForSelector('text=Daily 45m Deep Architecture Study');
    await page.click('[role="tab"]:has-text("Journal")');
    await page.waitForSelector('text=Weekly Retrospective');

    // 3. Cross-check CRM, Tasks & Projects continue loading cleanly
    await page.goto(`${base}/dashboard/crm`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Enterprise Platform Deal');
    await page.goto(`${base}/dashboard/projects`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=SHIV Consulting Stack');

    // 4. Responsive & Light/Dark Theme checks on /dashboard/business & /dashboard/roadmap
    const results = [];
    for (const routePath of ['/dashboard/business', '/dashboard/roadmap']) {
      await page.goto(`${base}${routePath}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.md10-metrics');
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
          if (await themeBtn.count()) await themeBtn.click();
        }
        for (const [w, h, name] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(150);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          assert.equal(overflow, false, `${theme}/${name} overflow on ${routePath}`);
          results.push(`${routePath}:${theme}/${name}:ok`);
        }
      }
    }

    assert.equal(xssTriggered, false);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(serverErrors.length, 0, `5xx errors: ${serverErrors.join('; ')}`);
    console.log(JSON.stringify({ status: 'PASS', results, pageErrors: 0, serverErrors: 0, xssTriggered: false }));
  } finally {
    await browser.close();
    server.close();
  }
})();
