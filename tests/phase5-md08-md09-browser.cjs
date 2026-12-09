const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p5-write';
const sessionCookie = process.env.P5_SESSION_COOKIE;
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

    // 1. MD-08 Job Hunter (/dashboard/jobs)
    await page.goto(`${base}/dashboard/jobs`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md08-metrics');
    const jTxt = await page.textContent('body');
    assert.ok(jTxt.includes('Distributed Systems Engineer'), 'Expected tracked job visible');
    assert.equal(xssTriggered, false, 'XSS must remain inert');

    for (const tabLabel of ['Application Kanban', 'Resumes', 'Analytics & Integrations', 'Applications']) {
      await page.click(`.md08-wrap [role="tab"]:has-text("${tabLabel}")`);
      await page.waitForTimeout(120);
    }

    // 2. MD-09 Master Settings (/dashboard/settings)
    await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md09-wrap');
    const sTxt = await page.textContent('body');
    assert.ok(sTxt.includes('Platform Owner') || await page.inputValue('.md09-wrap input[maxlength="120"]') === 'Platform Owner');

    for (const tabLabel of ['Sessions & Integrations', 'Selective Data Export & System', 'Profile, Localization & Modules']) {
      await page.click(`.md09-wrap [role="tab"]:has-text("${tabLabel}")`);
      await page.waitForTimeout(120);
    }

    // 3. Multi-viewport x Light/Dark overflow matrix across both routes
    const verified = [];
    for (const [route, sel] of [['/dashboard/jobs', '.md08-metrics'], ['/dashboard/settings', '.md09-wrap']]) {
      await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(sel);
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          const themeBtn = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button:has-text("Dark")').first();
          if (await themeBtn.count()) await themeBtn.click();
        }
        for (const [w, h, vp] of [[1440, 960, 'desktop'], [768, 900, 'tablet'], [390, 844, 'mobile']]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(100);
          const overflow = await page.evaluate(() => {
            const w = window.innerWidth;
            if (document.documentElement.scrollWidth <= w + 1) return false;
            return [...document.querySelectorAll('*')]
              .filter(el => el.getBoundingClientRect().right > w + 1)
              .slice(0, 5)
              .map(el => `${el.tagName}.${el.className}=${Math.round(el.getBoundingClientRect().right)}`);
          });
          assert.equal(overflow, false, `${route} ${theme}/${vp} horizontal overflow: ${JSON.stringify(overflow)}`);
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
