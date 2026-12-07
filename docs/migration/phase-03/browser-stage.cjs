const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { chromium } = require('/pw/playwright');

const sides = ['baseline', 'studio'];
const origin = side => 'https://' + side + '.phase03.test:3443';
const owner = 'owner@example.invalid';
const fixture = process.env.FIXTURE;
const out = '/screenshots/';
const server = https.createServer({
  key: fs.readFileSync('/test/key.pem'),
  cert: fs.readFileSync('/test/cert.pem'),
}, (req, res) => {
  const side = req.headers.host.split('.')[0];
  if (side === 'www') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end(req.headers.cookie ? 'cookie' : 'no cookie');
    return;
  }
  if (!sides.includes(side)) {
    res.writeHead(404).end();
    return;
  }
  const upstream = http.request({ hostname: side, port: 3000, method: req.method, path: req.url,
    headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => res.writeHead(502).end());
  req.pipe(upstream);
});

async function ready(page) {
  await page.locator('.workspace-heading h1').waitFor();
  await page.locator('.workspace-loading').waitFor({ state: 'hidden' });
  await page.evaluate(() => document.fonts.ready);
}

async function compare(page, files) {
  const encoded = files.map(file => fs.readFileSync(file).toString('base64'));
  return page.evaluate(async sources => {
    const data = await Promise.all(sources.map(async source => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height).data;
    }));
    let changed = 0;
    for (let n = 0; n < data[0].length; n += 4) {
      if (data[0].slice(n, n + 4).some((channel, i) => channel !== data[1][n + i])) changed++;
    }
    return [changed, data[0].length / 4];
  }, encoded);
}

async function run() {
  await new Promise(resolve => server.listen(3443, '127.0.0.1', resolve));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP *.phase03.test 127.0.0.1'] });
  const errors = [];
  const brokenAssets = [];
  try {
    const sizes = [['desktop', 1440, 900], ['tablet', 820, 1180], ['mobile', 390, 844]];
    for (const [device, width, height] of sizes) {
      const files = [];
      for (const side of sides) {
        const url = origin(side);
        const context = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true });
        const page = await context.newPage();
        page.on('pageerror', e => errors.push(side + ': ' + e.message));
        page.on('response', response => {
          if (response.status() >= 400 && response.url().startsWith(url) &&
              ['stylesheet', 'font', 'script', 'image'].includes(response.request().resourceType())) {
            brokenAssets.push(side + ': ' + new URL(response.url()).pathname);
          }
        });
        if (side === 'studio' && device === 'desktop') {
          assert.equal((await context.request.get(url + '/api/admin/session')).status(), 401);
          await page.goto(url + '/dashboard');
          await page.waitForURL('**/dashboard/login');
          console.log('PASS protected dashboard and API reject anonymous access');
        }
        await page.goto(url + '/dashboard/login');
        await page.getByLabel('Email').fill(owner);
        await page.getByLabel('Password').fill(fixture);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.waitForURL('**/dashboard');
        await ready(page);
        await page.getByText('Submissions', { exact: true }).first().waitFor();
        assert.equal(await page.locator('.master-workspace').count(), 1);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        files.push(out + side + '-' + device + '.png');
        await page.screenshot({ path: files.at(-1), animations: 'disabled' });
        console.log('PASS layout and login ' + side + ' ' + device);
        if (device === 'desktop') {
          await captureDetails(page, url, side);
          await page.goto(url + '/dashboard');
          await ready(page);
        }
        if (side === 'studio') {
          const toggle = page.getByRole('button', { name: 'Open navigation' });
          if (await toggle.isVisible()) {
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            await page.keyboard.press('Escape');
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          }
          if (device === 'desktop') {
            await exercise(page, context, url);
          }
        }
        await context.close();
      }
      const comparePage = await browser.newPage();
      const [changed, pixels] = await compare(comparePage, files);
      console.log('VISUAL ' + device + ' ' + changed + '/' + pixels + ' pixels changed');
      if (device === 'desktop') {
        for (const screen of ['projects', 'contacts', 'palette']) {
          const [changed, pixels] = await compare(comparePage, sides.map(side => out + side + '-' + screen + '.png'));
          console.log('VISUAL ' + screen + ' ' + changed + '/' + pixels + ' pixels changed');
        }
      }
      await comparePage.close();
    }
    const rate = await browser.newContext({ ignoreHTTPSErrors: true });
    const url = origin('studio');
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      const response = await rate.request.post(url + '/api/admin/login', {
        headers: { origin: url }, data: { email: 'limited@example.invalid', password: fixture },
      });
      statuses.push(response.status());
      if (response.status() === 429) break;
    }
    assert(statuses.includes(429) && statuses.slice(0, -1).every(status => status === 401));
    await rate.close();
    console.log('PASS repeated invalid synthetic logins reach the configured rate limit');
    assert.deepEqual(errors, []);
    assert.deepEqual(brokenAssets, []);
    console.log('PASS no browser exceptions or failed local asset responses');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

async function captureDetails(page, url, side) {
  for (const [section, marker] of [
    ['projects', 'Page 1 of 2'], ['contacts', 'Synthetic new contact'],
    ['settings', 'Reset preview'],
  ]) {
    await page.goto(url + '/dashboard/' + section);
    await ready(page);
    await page.getByText(marker, { exact: true }).first().waitFor();
    if (section === 'settings') {
      await page.getByLabel('Main black color picker', { exact: true }).fill('#f5f5f5');
    }
    await page.screenshot({ path: out + side + '-' + (section === 'settings' ? 'palette' : section) + '.png',
      animations: 'disabled' });
  }
}

async function exercise(page, context, url) {
  const request = context.request;
  const expired = await request.get(url + '/api/admin/session', { headers: { cookie: 'shiv_admin=' + 'e'.repeat(64) } });
  assert.equal(expired.status(), 401);
  console.log('PASS expired synthetic session rejected');
  await page.reload();
  await ready(page);
  assert.equal((await request.get(url + '/api/admin/session')).status(), 200);
  const cookie = (await context.cookies(url)).find(c => c.name === 'shiv_admin');
  assert(cookie.secure && cookie.httpOnly && cookie.sameSite === 'Strict' && cookie.domain === 'studio.phase03.test');
  const sibling = await request.get(origin('www') + '/');
  assert.equal(await sibling.text(), 'no cookie');
  console.log('PASS session survives reload; secure cookie confined to Studio host');
  const modulePaths = ['projects', 'forms', 'tasks', 'crm', 'contacts', 'appointments', 'experiences', 'types', 'approvals', 'settings', 'funny-reels', 'jobs'];
  for (const module of modulePaths) {
    const response = await page.goto(url + '/dashboard/' + module);
    assert.equal(response.status(), 200, module);
    await page.locator('#workspace-content').waitFor();
    await page.locator('.workspace-loading').waitFor({ state: 'hidden' });
    assert.equal(await page.getByText('Page not found', { exact: true }).count(), 0, module);
    console.log(['MODULE', module, ...(await page.getByRole('alert').allTextContents()).map(s => s.slice(0, 100))].join(' '));
  }
  for (const retired of ['agents', 'workflows', 'youtube', 'services']) {
    await page.goto(url + '/dashboard/' + retired);
    await page.waitForURL('**/dashboard');
  }
  console.log('PASS source-defined retired routes redirect to overview');
  await page.goto(url + '/dashboard/projects');
  await page.getByText('Page 1 of 2', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.getByText('Page 2 of 2', { exact: true }).waitFor();
  await page.getByRole('searchbox', { name: 'Search records' }).fill('Synthetic project 03');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Synthetic project 03' }).click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Types' }).click();
  await page.waitForURL('**/dashboard/types');
  console.log('PASS project pagination, search, editor dialog and section tabs');
  await page.goto(url + '/dashboard/contacts');
  await page.getByText('Synthetic read contact', { exact: true }).waitFor();
  await page.getByLabel('Filter messages').selectOption('unread');
  await page.getByText('Synthetic read contact', { exact: true }).waitFor({ state: 'hidden' });
  await page.getByText('Synthetic new contact', { exact: true }).waitFor();
  await page.goto(url + '/dashboard/appointments');
  await page.getByLabel('Filter inquiry source').selectOption('bookings');
  await page.getByLabel('Filter inquiry status').selectOption('pending');
  await page.getByText('Synthetic booking', { exact: true }).waitFor();
  console.log('PASS contact and appointment filters');
  await page.goto(url + '/dashboard/settings');
  const mainColor = page.getByLabel('Main black color picker', { exact: true });
  await mainColor.fill('#f5f5f5');
  const readColor = () => page.locator('.master-workspace').evaluate(node =>
    getComputedStyle(node).getPropertyValue('--dashboard-dark').trim());
  assert.equal(await readColor(), '#f5f5f5');
  await page.getByRole('button', { name: 'Reset preview' }).click();
  assert.equal(await readColor(), '#121212');
  console.log('PASS settings palette preview and reset');
  const cross = await request.post(url + '/api/admin/logout', { headers: { origin: origin('www') }, data: {} });
  assert.equal(cross.status(), 403);
  assert.equal((await request.get(url + '/api/admin/session')).status(), 200);
  const logout = await request.post(url + '/api/admin/logout', { headers: { origin: url }, data: {} });
  assert.equal(logout.status(), 200);
  assert.equal((await request.get(url + '/api/admin/session')).status(), 401);
  const member = await request.post(url + '/api/admin/login', { headers: { origin: url },
    data: { email: 'member@example.invalid', password: fixture } });
  assert.equal(member.status(), 401);
  console.log('PASS CSRF origin restriction, logout invalidation and non-owner rejection');
}

run().catch(error => { console.error(error); process.exitCode = 1; if (server.listening) server.close(); });
