const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p7-write';
const sessionCookie = process.env.P7_SESSION_COOKIE;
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

    // 1. MD-12 AI Model Lab (/dashboard/models)
    await page.goto(`${base}/dashboard/models`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=qwen2.5-coder:7b');
    await page.waitForSelector('text=Verified Hardware Telemetry');

    await page.click('[role="tab"]:has-text("Runtimes")');
    await page.waitForSelector('text=Mock Local Ollama');
    await page.click('[role="tab"]:has-text("Playground")');
    await page.waitForSelector('#pg-prompt');
    await page.click('[role="tab"]:has-text("Compare Runs")');
    await page.waitForSelector('text=Mock Ollama response');
    await page.click('[role="tab"]:has-text("Benchmarks & Evals")');
    await page.waitForSelector('text=Q4 Latency Suite');

    // 2. MD-15 Prompt Library (/dashboard/prompts)
    await page.goto(`${base}/dashboard/prompts`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('text=Architecture Audit');
    assert.equal(xssTriggered, false, 'XSS payload must remain inert');

    await page.click('[role="tab"]:has-text("Test & Evals")');
    await page.waitForSelector('text=Safe Literal Variable Substitution');
    await page.click('button:has-text("Preview Rendered Input")');
    await page.waitForSelector('text=without running scripts');
    await page.click('[role="tab"]:has-text("Revisions")');
    await page.waitForSelector('text=Restore Version');
    await page.click('[role="tab"]:has-text("Links")');
    await page.waitForSelector('text=project_workspace');

    // 3. Cross-check MD-10 & MD-11 continue loading cleanly alongside MD-12 & MD-15
    await page.goto(`${base}/dashboard/ideas`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Local LLM Quantization Idea');
    await page.goto(`${base}/dashboard/knowledge`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=RTX 3080 VRAM Research Note');

    // 4. Responsive & Light/Dark Theme Overflow Checks across /dashboard/models & /dashboard/prompts
    const results = [];
    for (const routePath of ['/dashboard/models', '/dashboard/prompts']) {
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
