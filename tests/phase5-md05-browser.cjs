const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'md05-write';
const sessionCookie = process.env.MD05_SESSION_COOKIE;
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

    await page.goto(`${base}/dashboard/experiences`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md05-metrics');

    const txt = await page.textContent('body');
    assert.ok(txt.includes('Shiv Cloud Systems'), 'Expected experience entry on timeline');
    assert.equal(xssTriggered, false, 'XSS must remain inert');

    // Switch through Skills Directory and Achievements & Certifications tabs
    await page.click('[role="tab"]:has-text("Skills Directory")');
    await page.waitForSelector('.md05-skill-chip');
    await page.click('[role="tab"]:has-text("Achievements & Certifications")');
    await page.waitForSelector('.md05-timeline-item');
    await page.click('[role="tab"]:has-text("Career Timeline")');

    // Open Extended Editor + Portfolio Card Preview
    await page.click('button:has-text("Edit & Preview")');
    await page.waitForSelector('dialog.md05-dialog');
    await page.waitForSelector('aside[aria-label="Portfolio presentation preview"]');
    await page.click('dialog.md05-dialog button:has-text("Close")');

    // Responsive & theme checks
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
        assert.equal(overflow, false, `${theme}/${name} overflow on /dashboard/experiences`);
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
