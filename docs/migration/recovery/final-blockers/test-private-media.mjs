import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, rename } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { database, query } from './lib/db.mjs';
import { MediaInputError, saveStoredImage } from './lib/local-media-storage.mjs';

assert.equal(process.env.DB_NAME, 'studio_final_blockers');
const root = process.env.STUDIO_PRIVATE_MEDIA_ROOT;
const base = process.env.APP_ORIGIN;
const api = '/api/admin/instagram';
const owner = process.env.ADMIN_EMAIL;
const password = 'Synthetic private photo acceptance';
const digest = b => createHash('sha256').update(b).digest('hex');
let cookie;
async function request(path, expected, method = 'GET', data, extra = {}, authenticated = true) {
  const isJson = data !== undefined && !Buffer.isBuffer(data);
  const response = await fetch(base + path, {
    method, redirect: 'error', body: isJson ? JSON.stringify(data) : data,
    headers: { origin: base, ...(isJson && { 'content-type': 'application/json' }),
      ...(authenticated && cookie ? { cookie } : {}), ...extra }, signal: AbortSignal.timeout(8000),
  });
  assert.equal(response.status, expected, method + ' ' + path.replace(/\b[a-f0-9-]{36}\b/g, '[id]'));
  return response;
}
try {
  const [recovered] = await query('SELECT owner_id,COUNT(*) n FROM studio_photos GROUP BY owner_id');
  assert.equal(Number(recovered.n), 36);
  await query('UPDATE users SET email=?,password=? WHERE id=?', [owner, await bcrypt.hash(password, 4), recovered.owner_id]);
  await query('DELETE FROM next_sessions');
  await request(api, 401, 'GET', undefined, {}, false);
  const login = await request('/api/admin/login', 200, 'POST', { email: owner, password });
  const set = login.headers.get('set-cookie');
  assert.match(set, /Secure/i);
  assert.match(set, /HttpOnly/i);
  assert.match(set, /SameSite=strict/i);
  cookie = set.split(';')[0];
  const list = await (await request(api, 200)).json();
  assert.equal(list.photos_total, 36);
  assert.equal(list.albums.length, 0);
  assert(list.photos.every(p => !('storage_key' in p)));
  const manifest = JSON.parse(await readFile('/archive/portfolio-blob-export/manifest.json'));
  const keys = new Set(manifest.map(x => x.sha256));
  const rows = await query('SELECT id,storage_key FROM studio_photos');
  let original = 0;
  for (const item of rows) {
    const response = await request(api + '/media/' + item.id, 200);
    assert.match(response.headers.get('cache-control'), /private, no-store/);
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), item.storage_key.slice(0,-4));
    if (keys.has(item.storage_key.slice(0,-4))) original++;
  }
  assert.equal(original, 36);
  const sample = list.photos[0];
  const thumb = await request(sample.url + '?thumbnail=1', 200);
  const resized = await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();
  assert(resized.width <= 360 && resized.height <= 360);
  const download = await request(sample.url + '?download=1', 200);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  await request(sample.url, 401, 'GET', undefined, {}, false);
  await request('/api/media/photos/' + rows[0].storage_key, 404);
  const hidden = randomUUID();
  await query('INSERT INTO studio_photos(id,owner_id,sha256,dhash,storage_key,metadata) SELECT ?,99998,sha256,dhash,storage_key,metadata FROM studio_photos WHERE id=?', [hidden, sample.id]);
  await request(api + '/media/' + hidden, 404);
  await query('DELETE FROM studio_photos WHERE id=?', [hidden]);
  console.log('PASS all 36 photos read through authenticated HTTP, private checks, thumbnail and download');

  const localProjectFiles = await readdir('/archive/project-media');
  let projectFiles = 0;
  for (const name of localProjectFiles) {
    const bytes = await readFile('/archive/project-media/' + name);
    assert.equal(digest(bytes), name.split('.')[0]);
    try {
      const media = await saveStoredImage('/public-media','projects',bytes);
      const response = await request('/api/media/projects/' + media.filename, 200, 'GET', undefined, {}, false);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
      projectFiles++;
    } catch (error) {
      if (!(error instanceof MediaInputError)) throw error;
    }
  }
  console.log('PROJECT ASSETS exact-byte public test passed',projectFiles,'of',localProjectFiles.length,'archived hash verified for all');

  const fixture = await sharp({ create: { width: 500, height: 400, channels: 3, background: '#345678' } }).png().toBuffer();
  const post = () => request(api + '/photos', 200, 'POST', fixture, { 'content-type': 'image/png', 'x-photo-name': 'Synthetic Fixture' });
  const uploaded = await (await post()).json();
  assert.equal((await (await post()).json()).id, uploaded.id);
  await request(api + '/photos', 403, 'POST', fixture, { origin: 'https://other.example.invalid', 'content-type': 'image/png' });
  const album = await (await request(api + '/albums', 200, 'POST', { name: 'Synthetic album' })).json();
  await request(api + '/albums/' + album.id, 200, 'POST', { photo_ids: [uploaded.id] });
  await request(api + '/albums/' + album.id, 404, 'POST', { photo_ids: [hidden] });
  const after = await (await request(api, 200)).json();
  assert.deepEqual(after.albums[0].photo_ids, [uploaded.id]);
  await request(api + '/albums/' + album.id, 200, 'DELETE');
  await request(uploaded.url, 200);
  const [f] = await query('SELECT storage_key FROM studio_photos WHERE id=?', [uploaded.id]);
  const file = root + '/photos/' + f.storage_key;
  await rename(file, file + '.fixture-missing');
  await request(uploaded.url, 404);
  await rename(file + '.fixture-missing', file);
  await request(uploaded.url, 200);
  await request(api + '/photos/' + uploaded.id, 200, 'DELETE');
  await request(uploaded.url, 404);
  assert.equal(Number((await query('SELECT COUNT(*) n FROM studio_photos'))[0].n), 36);
  const publicProjects = await (await request('/api/v1/projects', 200)).json();
  assert.deepEqual(publicProjects.map(p => Number(p.id)).sort((a,b) => a-b), [1,2,3,4,5,6]);
  const forms = await (await request('/api/admin/forms?page=1', 200)).json();
  assert.equal(forms.count, 5);
  const projectInput = { title: 'Synthetic admin project', description: 'Isolated fixture',
    category: publicProjects[0].category, technologies: [], gallery: [] };
  await request('/api/admin/projects', 200, 'POST', projectInput);
  const [created] = await query('SELECT id FROM projects WHERE title=?', [projectInput.title]);
  assert(created);
  await request('/api/admin/projects/' + created.id, 200, 'PUT', { ...projectInput, description: 'Updated fixture' });
  assert.equal((await query('SELECT description FROM projects WHERE id=?', [created.id]))[0].description, 'Updated fixture');
  await request('/api/admin/projects/' + created.id, 200, 'DELETE');
  assert.equal((await query('SELECT id FROM projects WHERE id=?', [created.id])).length, 0);
  console.log('PASS authenticated reconciled forms and six project reads, synthetic project create, edit and deletion');
  await request('/api/admin/logout', 200, 'POST', {});
  await request(api, 401);
  console.log('PASS synthetic uploads, deduplication, CSRF rejection, album transactions, deletion, missing-file recovery and logout');
} finally { await database().end(); }
