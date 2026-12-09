const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p4-write';
const sessionCookie = process.env.P4_SESSION_COOKIE;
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
      if (res.status() >= 500) {
        if (res.status() === 503 && res.url().includes('/api/admin/gaming-private-reels/')) return;
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. MD-06 Gaming Studio (/dashboard/funny-reels)
    await page.goto(`${base}/dashboard/funny-reels`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md06-metrics');
    const studioText = await page.textContent('body');
    assert.ok(studioText.includes('Ace Clutch Highlight'), 'Expected reviewed reel visible');
    assert.equal(xssTriggered, false, 'XSS must remain inert in MD-06');

    for (const tabLabel of ['Source Management', 'Media Library', 'Publishing Overview', 'Analytics', 'Review Queue & Reels']) {
      await page.click(`.md06-wrap [role="tab"]:has-text("${tabLabel}")`);
      await page.waitForTimeout(100);
    }

    // 2. MD-07 Gaming AI V7 (/dashboard/gaming-v7)
    await page.goto(`${base}/dashboard/gaming-v7`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md07-metrics');
    const v7Text = await page.textContent('body');
    assert.ok(v7Text.includes('HEALTHY'), 'Expected worker telemetry HEALTHY in fresh synthetic fixture');
    assert.ok(v7Text.includes('71%'), 'Expected GPU telemetry rendered cleanly');

    for (const tabLabel of ['Candidates', 'QA & Video Preview', 'Checkpoints & Errors', 'Worker & Readiness', 'Pipeline & Jobs']) {
      await page.click(`.md07-wrap [role="tab"]:has-text("${tabLabel}")`);
      await page.waitForTimeout(100);
    }

    // 3. Responsive & Light/Dark checks across both routes
    const verified = [];
    for (const route of ['/dashboard/funny-reels', '/dashboard/gaming-v7']) {
      await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(route.includes('v7') ? '.md07-metrics' : '.md06-metrics');
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
          if (await themeBtn.count()) await themeBtn.click();
        }
        for (const [w, h, vp] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(100);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          assert.equal(overflow, false, `${route} ${theme}/${vp} horizontal overflow`);
          verified.push(`${route}:${theme}/${vp}`);
        }
      }
    }

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(serverErrors.length, 0, `5xx errors: ${serverErrors.join('; ')}`);
    console.log(JSON.stringify({ status: 'PASS', matrixCount: verified.length, pageErrors: 0, serverErrors: 0 }));
  } finally {
    await browser.close();
    server.close();
  }
})();
