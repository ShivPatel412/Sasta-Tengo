import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { database } from './lib/db.mjs';

const db = database();
const email = 'phase02-owner@example.invalid';
const password = 'Synthetic Phase 2 fixture only';
const origin = 'http://localhost:3000';
const endpoint = 'http://127.0.0.1:3000/api/admin/';
const get = (name, cookie) => fetch(endpoint + name, { headers: { cookie } });
const post = (name, data, cookie = '') => fetch(endpoint + name, {
  method: 'POST',
  headers: { origin, cookie, 'content-type': 'application/json' },
  body: JSON.stringify(data),
});
try {
  await db.execute('INSERT INTO users(id,name,email,password,created_at,updated_at) VALUES (99998,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())',
    ['Synthetic owner', email, await bcrypt.hash(password, 4)]);
  const login = await post('login', { email, password });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const token = cookie.split('=')[1];
  const hash = createHash('sha256').update(token).digest('hex');
  const [rows] = await db.execute('SELECT token_hash FROM next_sessions WHERE user_id=99998');
  assert.deepEqual(rows.map(row => row.token_hash), [hash]);
  assert.equal((await get('session', cookie)).status, 200);
  await db.execute('UPDATE next_sessions SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE token_hash=?', [hash]);
  assert.equal((await get('session', cookie)).status, 401);
  const relogin = await post('login', { email, password });
  assert.equal(relogin.status, 200);
  const active = relogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('logout', {}, active)).status, 200);
  assert.equal((await get('session', active)).status, 401);
  const [[remaining]] = await db.execute('SELECT COUNT(*) n FROM next_sessions WHERE user_id=99998 AND expires_at>UTC_TIMESTAMP()');
  assert.equal(Number(remaining.n), 0);
  console.log('PASS staged application login, session hash, expiry and logout');
} finally {
  await db.execute('DELETE FROM next_sessions WHERE user_id=99998');
  await db.execute('DELETE FROM users WHERE id=99998');
  await db.end();
}
