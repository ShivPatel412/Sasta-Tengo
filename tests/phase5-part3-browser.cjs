const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p3-write';
const sessionCookie = process.env.P3_SESSION_COOKIE;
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
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('response', res => { if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`); });

    const routes = [
      ['/dashboard/tasks', '.md03-metrics', 'Connect MD-03 task'],
      ['/dashboard/projects', '.md04-metrics', 'Integrated Part3 Platform'],
      ['/dashboard/experiences', '.md05-metrics', 'Principal Integration Architect']
    ];
    const verified = [];

    for (const [route, selector, expectedText] of routes) {
      await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(selector);
      const txt = await page.textContent('body');
      assert.ok(txt.includes(expectedText), `Expected "${expectedText}" on ${route}`);

      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
          if (await themeBtn.count()) await themeBtn.click();
        }
        for (const [w, h, vp] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(100);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          assert.equal(overflow, false, `${route} ${theme}/${vp} overflow`);
          verified.push(`${route}:${theme}/${vp}`);
        }
      }
    }

    assert.equal(pageErrors.length, 0);
    assert.equal(serverErrors.length, 0);
    console.log(JSON.stringify({ status: 'PASS', matrixCount: verified.length, pageErrors: 0, serverErrors: 0 }));
  } finally {
    await browser.close();
    server.close();
  }
})();
