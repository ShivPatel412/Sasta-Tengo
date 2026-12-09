const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/pw/node_modules/playwright');

const appHost = process.env.PW_TARGET_HOST || 'p6-write';
const sessionCookie = process.env.P6_SESSION_COOKIE;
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

    // 1. Check Idea Vault workspace (/dashboard/ideas)
    await page.goto(`${base}/dashboard/ideas`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md10-metrics');
    await page.waitForSelector('.md10-card');
    const ideaBody = await page.textContent('body');
    assert.ok(ideaBody.includes('Local Hybrid AI Vault'), 'Created idea visible');
    assert.ok(ideaBody.includes('Converted to Workspace'), 'Converted workspace link visible');

    await page.click('[role="tab"]:has-text("Business Model")');
    await page.waitForSelector('text=unverified estimates');
    await page.click('[role="tab"]:has-text("AI Threads")');
    await page.waitForSelector('text=Architecture Review Thread');
    await page.click('[role="tab"]:has-text("Docs & Links")');
    await page.waitForSelector('text=Architecture PDF Spec');
    await page.click('[role="tab"]:has-text("Roadmap & Reminders")');
    await page.waitForSelector('text=Revision History');
    assert.equal(xssTriggered, false, 'XSS must remain inert on Idea Vault');

    // 2. Check Knowledge Base workspace (/dashboard/knowledge)
    await page.goto(`${base}/dashboard/knowledge`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md11-metrics');
    await page.waitForSelector('.md11-card');
    await page.fill('input[aria-label="Keyword search"]', 'Phase 6 Safe Markdown Blueprint');
    await page.waitForTimeout(350);
    await page.click('.md11-card:has-text("Phase 6 Safe Markdown Blueprint")');
    await page.waitForSelector('h3:has-text("Phase 6 Safe Markdown Blueprint")');
    await page.waitForSelector('.safe-markdown');
    const blockedLinks = await page.locator('.safe-markdown a[href^="javascript:"]').count();
    assert.equal(blockedLinks, 0, 'Unsafe javascript: links must be stripped');
    const safeLinks = await page.locator('.safe-markdown a[href="https://shivpatel.in/"]').count();
    assert.equal(safeLinks, 1, 'Valid https link rendered');

    await page.click('[role="tab"]:has-text("Relationships")');
    await page.waitForSelector('text=resourced_for');
    await page.click('[role="tab"]:has-text("Retrieval & Citations")');
    await page.fill('input[aria-label="Ask knowledge base"]', 'RTX 3080 blueprint');
    await page.click('button:has-text("Retrieve Citations")');
    await page.waitForSelector('text=score');
    await page.click('[role="tab"]:has-text("Knowledge Graph")');
    await page.waitForSelector('.md11-graph-svg circle');
    await page.click('[role="tab"]:has-text("Library & Notes")');
    await page.waitForSelector('.md11-metrics');

    // 3. Check MD-04 Projects & MD-03 Tasks integration
    await page.goto(`${base}/dashboard/projects`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md04-metrics');
    await page.waitForSelector('text=Local Hybrid AI Vault');

    await page.goto(`${base}/dashboard/tasks`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.md03-metrics');
    await page.waitForSelector('text=Benchmark Local RAG Embeddings');

    // 4. Responsive & Light/Dark theme overflow checks on both /dashboard/ideas & /dashboard/knowledge
    const results = [];
    for (const routePath of ['/dashboard/ideas', '/dashboard/knowledge']) {
      await page.goto(`${base}${routePath}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(routePath.includes('ideas') ? '.md10-metrics' : '.md11-metrics');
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
