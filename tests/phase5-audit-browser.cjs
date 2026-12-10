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

    const results = [];
    for (const routePath of ALL_MODULE_ROUTES) {
      const response = await page.goto(base + routePath, {waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200,routePath);
      await page.locator('nav[aria-label="Master dashboard"]').waitFor();
      assert.equal(await page.locator('nav[aria-label="Master dashboard"] a').count(),17);
      await page.getByLabel('Dashboard theme').waitFor();
      await page.locator('.workspace-loading').waitFor({state:'hidden'});
      for (const theme of ['light','dark']) {
        await page.getByLabel('Dashboard theme').selectOption(theme);
        await page.waitForFunction(expected=>document.documentElement.dataset.masterTheme===expected,theme);
        for (const [w,h] of VIEWPORTS) {
          await page.setViewportSize({width:w,height:h});
          await page.evaluate(()=>new Promise(requestAnimationFrame));
          const overflow = await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth + 1);
          results.push({routePath,theme,width:w,overflow});
          if (['/dashboard','/dashboard/knowledge','/dashboard/server'].includes(routePath)&&[390,1440].includes(w)) {
            await page.screenshot({path:'/work/artifacts/'+routePath.replaceAll('/','-').slice(1)+'-'+theme+'-'+w+'.png'});
          }
        }
      }
    }
    const viewportResults=results;
    fs.writeFileSync('/work/artifacts/matrix.json',JSON.stringify({results,pageErrors,serverErrors,xssTriggered},null,2));
    console.log(JSON.stringify({tested:results.length,overflow:results.filter(row=>row.overflow),pageErrors,serverErrors}));
    assert.equal(results.filter(row=>row.overflow).length,0);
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
