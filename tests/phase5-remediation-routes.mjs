import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const methods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
const guards = {
  admin: /\badmin\(/,
  origin: /\bsameOrigin\(/,
  readOnly: /\bassertWritable\(/,
  rate: /\brateLimit\(/,
  boundedBody: /\bbody\(request,\s*\d+/,
  localOnly: /\brequireLocalMaster\(/
};
async function files(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await files(path));
    else if (entry.name === 'route.js') result.push(path);
  }
  return result;
}
const base = process.env.P9_WRITE_URL;
const origin = 'https://localhost:3443';
if (base) assert.match(new URL(base).hostname, /^remedy-[a-z0-9]+-write$/i, 'Use isolated staging only.');

const results = [];
for (const file of (await files('app/api')).sort()) {
  const route = file.replace(/^app/, '').replace(/\/route\.js$/, '');
  const source = await readFile(file, 'utf8');
  const exports = methods.filter(method => new RegExp('export (?:async )?(?:function|const) ' + method + '\\b|\\bas ' + method + '\\b').test(source));
  const observed = Object.entries(guards).filter(([, expression]) => expression.test(source)).map(([name]) => name);
  const row = { route, exports, observed, runtime: [] };
  results.push(row);
  if (!base || !route.startsWith('/api/admin/') || !observed.includes('admin')) continue;
  // One representative URL per route file. Never send valid mutation data.
  const path = route === '/api/admin/[...path]' ? '/api/admin/projects'
    : route.replace(/\/\[\[\.\.\.path\]\]/g, '').replace(/\[[^\]]+\]/g, '1');
  for (const method of exports) {
    const safeRead = method === 'GET' || method === 'HEAD';
    const headers = { origin, ...(safeRead ? {} : { 'content-type': 'application/json' }) };
    const response = await fetch(base + path, {
      method, headers, body: safeRead ? undefined : '{}', signal: AbortSignal.timeout(8000)
    });
    row.runtime.push([method, response.status, /no-store/i.test(response.headers.get('cache-control') || '')]);
    await response.body?.cancel();
  }
}
console.log(JSON.stringify(results, null, 2));
const unexpected = results.flatMap(row => row.runtime
  .filter(([, status, privateCache]) => ![401, 403, 404].includes(status) || !privateCache)
  .map(result => [row.route, ...result]));
if (unexpected.length) {
  console.error(JSON.stringify(unexpected));
  process.exitCode = 1;
}
