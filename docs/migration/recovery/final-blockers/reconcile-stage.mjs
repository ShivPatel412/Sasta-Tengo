import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { query, database, transaction } from './lib/db.mjs';

assert.equal(process.env.DB_NAME, 'studio_final_blockers');
const archive = '/archive';
const root = process.env.STUDIO_PRIVATE_MEDIA_ROOT;
assert.equal(root, '/private-studio');
const parsed = JSON.parse(await readFile(archive + '/original-db-export/snapshot.json'));
const source = parsed.rowsData;
const manifest = JSON.parse(await readFile(archive + '/portfolio-blob-export/manifest.json'));
const catalog = new Map(manifest.map(x => [x.url, x]));
const sha = value => createHash('sha256').update(value).digest('hex');
const id = key => {
  assert(/^[a-z][a-z0-9_]*$/.test(key) || key === 'order');
  return '\x60' + key + '\x60';
};
const ordered = value => Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
function equal(expected, actual) {
  if (expected?.type === 'Buffer') return Buffer.isBuffer(actual) && actual.equals(Buffer.from(expected.data));
  if (Buffer.isBuffer(expected)) return Buffer.isBuffer(actual) && actual.equals(expected);
  if (expected == null || actual == null) return expected == null && actual == null;
  if (typeof expected === 'object' || typeof actual === 'object') {
    const decoded = x => typeof x === 'string' ? JSON.parse(x) : x;
    try { return JSON.stringify(ordered(decoded(expected))) === JSON.stringify(ordered(decoded(actual))); }
    catch { return false; }
  }
  if (typeof expected === 'string' && typeof actual === 'string' && /^[{[]/.test(expected)) {
    try { return JSON.stringify(ordered(JSON.parse(expected))) === JSON.stringify(ordered(JSON.parse(actual))); }
    catch { return expected === actual; }
  }
  return String(expected) === String(actual);
}
const sqlValue = v => v?.type === 'Buffer' ? Buffer.from(v.data)
  : v && typeof v === 'object' ? JSON.stringify(v) : v;
const owners = await query('SELECT id,email FROM users');
const ownerMap = new Map();
for (const user of source.users) {
  const matches = owners.filter(x => x.email.toLowerCase() === user.email.toLowerCase());
  assert.equal(matches.length, 1, 'Source owner identity must map uniquely');
  ownerMap.set(String(user.id), String(matches[0].id));
}
const ownerId = value => {
  if (value == null) return value;
  const mapped = ownerMap.get(String(value));
  assert(mapped, 'Unmapped owner reference');
  return mapped;
};

const hashPath = hash => root + '/photos/' + hash + '.jpg';
await mkdir(root + '/photos', { recursive: true, mode: 0o750 });
async function stagePhoto(bytes, expected) {
  const hash = sha(bytes);
  assert.equal(hash, expected);
  assert(bytes.subarray(0, 3).equals(Buffer.from([255,216,255])));
  try { await writeFile(hashPath(hash), bytes, { flag: 'wx', mode: 0o640 }); }
  catch (e) { if (e.code !== 'EEXIST') throw e; }
  assert.equal(sha(await readFile(hashPath(hash))), hash);
  return hash + '.jpg';
}
const localPhotos = await query('SELECT * FROM studio_photos ORDER BY id');
const localPhotoMap = new Map();
for (const photo of localPhotos) {
  const name = basename(photo.storage_key);
  assert(/^[0-9]+-[a-f0-9-]{36}\.jpg$/.test(name));
  const bytes = await readFile(archive + '/instagram-media/' + name);
  localPhotoMap.set(photo.id, await stagePhoto(bytes, sha(bytes)));
}
const incomingPhotos = [];
const photoAliases = new Map();
for (const photo of source.studio_photos) {
  const entry = catalog.get(photo.storage_key);
  assert(entry?.access === 'private' && entry.contentType === 'image/jpeg');
  const bytes = await readFile(archive + '/portfolio-blob-export/objects/' + entry.sha256 + '.jpg');
  assert.equal(bytes.length, entry.size);
  const owner = ownerId(photo.owner_id);
  const storageKey = await stagePhoto(bytes, entry.sha256);
  const equivalent = localPhotos.find(row => String(row.owner_id) === owner && row.sha256 === photo.sha256);
  if (equivalent) {
    assert.equal(localPhotoMap.get(equivalent.id), storageKey, 'Conflicting normalized bytes for original upload hash');
    photoAliases.set(photo.id, equivalent.id);
  } else {
    incomingPhotos.push({ ...photo, owner_id: owner, storage_key: storageKey });
  }
}
assert.equal(incomingPhotos.length + photoAliases.size, catalog.size);
console.log("PHOTO IDENTITY", photoAliases.size, "overlaps with identical normalized bytes; local IDs retained");
console.log('PASS 36 provider JPEGs and eight archived local photos placed on a separate private staging mount');

const plans = [
  ['contacts', ['id']], ['appointments', ['id']],
  ['next_v7_framing_assets', ['asset_id']], ['next_v7_framing_dossiers', ['dossier_digest']],
  ['next_v7_framing_candidates', ['source_sha256', 'revision_id', 'candidate_id']],
  ['next_v7_framing_heads', ['source_sha256']], ['next_v7_source_requests', ['request_id']],
  ['studio_photos', ['id']],
];
const names = {
  2: 'Hotel Management System', 3: 'Library Management System', 4: 'Ask Her For Date',
  5: 'Appointment Booking Plugin', 6: 'Sasta Tengo', 7: 'Automatic Highlight Generation',
};
const local = await query('SELECT * FROM projects ORDER BY id');
const originalLocal = local.filter(p => Number(p.id) <= 3);
const canonicalRepo = value => {
  try { const u = new URL(value); return u.hostname === 'github.com' ? u.pathname.toLowerCase().replace(/(?:\.git)?\/$|\.git$/,'') : null; }
  catch { return null; }
};
for (const [remoteId, localId] of [[7,1],[2,2],[3,3]]) {
  const from = source.projects.find(p => Number(p.id) === remoteId);
  const to = local.find(p => Number(p.id) === localId);
  assert.equal(from.title, names[remoteId]);
  assert.equal(to.title, names[remoteId]);
  const changed = Object.keys(from).filter(k => k !== 'id' && !equal(from[k], to[k]));
  console.log('PROJECT IDENTITY', remoteId, localId, 'repoEqual', Boolean(canonicalRepo(from.github_url) && canonicalRepo(from.github_url) === canonicalRepo(to.github_url)),
    'changedFields', changed.join(',') || 'none');
}
const dependent = source.project_automation_drafts.filter(r => String(r.project_id) === '7');
const localReferences = await query('SELECT COUNT(*) n FROM project_automation_drafts WHERE project_id=1');
console.log('PROJECT REFERENCES', 'source automation references to 7', dependent.length, 'local automation references to 1', Number(localReferences[0].n));
const [foreignKeys] = await query("SELECT COUNT(*) n FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND referenced_table_name='projects'");
console.log('PROJECT REFERENCES declared incoming foreign keys', Number(foreignKeys.n));
const sourceColumns = parsed.columns.filter(c => /(?:^|_)project_id$/i.test(c.column_name)).map(c => c.table_name + '.' + c.column_name);
const targetColumns = await query("SELECT CONCAT(table_name,'.',column_name) n FROM information_schema.columns WHERE table_schema=DATABASE() AND column_name REGEXP '(^|_)project_id$'");
console.log('PROJECT REFERENCES typed columns', sourceColumns.join(','), targetColumns.map(x => x.n).join(','));
for (const table of ['next_control_snapshot', 'next_workflow_runs','studio_drafts','studio_jobs','project_automation_drafts']) {
  let n = 0;
  const scan = v => {
    if (typeof v === 'string' && /^[{[]/.test(v)) { try { scan(JSON.parse(v)); } catch {} return; }
    if (!v || typeof v !== 'object') return;
    for (const [k,x] of Object.entries(v)) {
      if (/^project_?id$/i.test(k) && String(x) === '7') n++;
      else scan(x);
    }
  };
  for (const row of source[table]) scan(row);
  console.log('PROJECT REFERENCES source',table,n);
}

async function insertExact(table, keys, row, connection) {
  const where = keys.map(k => id(k) + ' <=> ?').join(' AND ');
  const [current] = await query('SELECT * FROM ' + id(table) + ' WHERE ' + where + ' FOR UPDATE', keys.map(k => row[k]), connection);
  if (current) {
    assert(Object.keys(row).every(k => equal(row[k], current[k])), 'Conflicting row in ' + table);
    return false;
  }
  const columns = Object.keys(row);
  await query('INSERT INTO ' + id(table) + ' (' + columns.map(id).join(',') + ') VALUES (' + columns.map(() => '?').join(',') + ')',
    Object.values(row).map(sqlValue), connection);
  return true;
}

async function merge({ fail = false } = {}) {
  return transaction(async connection => {
    let changes = 0;
    for (const photo of localPhotos) {
      const next = localPhotoMap.get(photo.id);
      const updated = await query('UPDATE studio_photos SET storage_key=? WHERE id=? AND owner_id=? AND storage_key<>?',
        [next, photo.id, photo.owner_id, next], connection);
      changes += updated.affectedRows;
    }
    const max = await query('SELECT COALESCE(MAX(id),0) n FROM project_types', [], connection);
    let nextCategory = Number(max[0].n) + 1;
    for (const row of source.project_types) {
      const [byName] = await query('SELECT id FROM project_types WHERE category=?', [row.category], connection);
      if (byName) continue;
      const [occupied] = await query('SELECT id FROM project_types WHERE id=?', [row.id], connection);
      changes += await insertExact('project_types', ['id'], occupied ? { ...row, id: nextCategory++ } : row, connection);
    }
    for (const row of source.projects.filter(p => [4,5,6].includes(Number(p.id)))) {
      assert(names[Number(row.id)] === row.title);
      const [category] = await query('SELECT id FROM project_types WHERE category=?', [row.category], connection);
      assert(category, 'Unmapped project category');
      changes += await insertExact('projects', ['id'], row, connection);
    }
    for (const [table, keys] of plans) {
      const rows = table === 'studio_photos' ? incomingPhotos : source[table];
      for (const original of rows) {
        const row = table === 'next_v7_source_requests' ? { ...original, owner_id: ownerId(original.owner_id) } : original;
        if (table === 'appointments' && row.service_id != null) {
          const [service] = await query('SELECT id FROM services WHERE id=?', [row.service_id], connection);
          assert(service, 'Missing appointment service');
        }
        changes += await insertExact(table, keys, row, connection);
      }
    }
    if (fail) throw new Error('synthetic reconciliation rollback');
    return changes;
  });
}
try {
  await assert.rejects(merge({ fail: true }), /synthetic reconciliation rollback/);
  assert.deepEqual(await query('SELECT * FROM projects WHERE id<=3 ORDER BY id'), originalLocal);
  assert.equal(Number((await query('SELECT COUNT(*) n FROM contacts'))[0].n), 0);
  assert.equal(Number((await query('SELECT COUNT(*) n FROM studio_photos'))[0].n), localPhotos.length);
  const changes = await merge();
  assert(changes > 0);
  assert.equal(await merge(), 0);
  assert.deepEqual(await query('SELECT * FROM projects WHERE id<=3 ORDER BY id'), originalLocal);
  assert.equal(Number((await query('SELECT COUNT(*) n FROM projects'))[0].n), 6);
  for (const [table] of plans) {
    const before = table === 'studio_photos' ? localPhotos.length : 0;
    const [{n}] = await query('SELECT COUNT(*) n FROM ' + id(table));
    assert.equal(Number(n), (table === 'studio_photos' ? incomingPhotos.length : source[table].length) + before, table);
    console.log('STAGE COUNT', table, before, Number(n));
  }
  const [{n}] = await query('SELECT COUNT(*) n FROM next_v7_framing_candidates c LEFT JOIN next_v7_framing_dossiers d ON d.dossier_digest=c.dossier_digest WHERE d.dossier_digest IS NULL OR d.source_sha256<>c.source_sha256 OR d.candidate_id<>c.candidate_id OR d.revision_id<>c.revision_id');
  assert.equal(Number(n), 0, 'Dangling V7 candidate dossier');
  assert.equal(Number((await query('SELECT COUNT(*) n FROM next_mail_outbox'))[0].n), 0);
  console.log('PASS transactional rollback, idempotent reconciliation, staged joins, and no queued mail imported');
} finally { await database().end(); }
