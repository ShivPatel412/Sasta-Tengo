import {clientIp as publicClientIp,rateLimit as publicRateLimit} from './rate-limit.mjs';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers.js';
import { query, transaction, HttpError } from './db.mjs';
const cookieName = 'shiv_admin';
const validToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const hash = token => createHash('sha256').update(token).digest('hex');
export async function admin() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!validToken(token) || !process.env.ADMIN_EMAIL) throw new HttpError(401, 'Please sign in.');
  const rows = await query(`SELECT u.id,u.email,u.name FROM next_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP()`, [hash(token)]);
  if (!rows[0] || rows[0].email.toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase()) throw new HttpError(401, 'Please sign in.');
  return rows[0];
}
export function sameOrigin(request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'Cross-site request blocked.');
  if (!process.env.APP_ORIGIN || request.headers.get('origin') !== new URL(process.env.APP_ORIGIN).origin) throw new HttpError(403, 'Origin not allowed.');
}
export async function signIn(email, password) {
  const user = (await query('SELECT id,email,password FROM users WHERE email=? LIMIT 1', [email]))[0];
  // Laravel bcrypt uses $2y$. Other hash algorithms need an explicit password reset.
  const allowed = user && process.env.ADMIN_EMAIL && user.email.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase();
  const valid = await bcrypt.compare(password, user?.password?.replace(/^\$2y\$/, '$2b$') || '$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW');
  if (!allowed || !valid) throw new HttpError(401, 'Invalid credentials.');
  const token = randomBytes(32).toString('hex');
  const jar = await cookies();
  const previous = jar.get(cookieName)?.value;
  await transaction(async connection => {
    await query('INSERT INTO next_sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR))', [hash(token), user.id], connection);
    if(validToken(previous)) await query('DELETE FROM next_sessions WHERE token_hash=? AND user_id=?', [hash(previous),user.id], connection);
  });
  jar.set(cookieName, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 8 * 3600 });
}
export async function signOut() {
  const jar = await cookies(); const token = jar.get(cookieName)?.value;
  if (validToken(token)) await query('DELETE FROM next_sessions WHERE token_hash=?', [hash(token)]);
  jar.delete(cookieName);
}

export function clientIp(request){return publicClientIp(request);}
export async function rateLimit(request,kind,key=''){return publicRateLimit(request,kind,key);}

 // Session references are derived identifiers, never bearer tokens or stored token hashes.
const sessionRef = tokenHash => createHash('sha256').update('session-reference:v1:'+tokenHash).digest('hex');
export async function listSessions(ownerId,currentToken,run=query){
  const currentHash=validToken(currentToken)?hash(currentToken):null;
  const rows=await run('SELECT token_hash,expires_at FROM next_sessions WHERE user_id=? AND expires_at>UTC_TIMESTAMP() ORDER BY expires_at DESC',[ownerId]);
  return rows.map(row=>({id:sessionRef(row.token_hash),expiresAt:row.expires_at,current:row.token_hash===currentHash}));
}
export async function revokeSession(ownerId,id,currentToken,run=query){
  if(!validToken(id))throw new HttpError(400,'Invalid session reference.');
  const currentHash=validToken(currentToken)?hash(currentToken):null;
  const rows=await run('SELECT token_hash FROM next_sessions WHERE user_id=? AND expires_at>UTC_TIMESTAMP()',[ownerId]);
  const target=rows.find(row=>sessionRef(row.token_hash)===id);
  if(!target)throw new HttpError(404,'Session not found.');
  if(target.token_hash===currentHash)throw new HttpError(409,'Use logout to end your current session.');
  await run('DELETE FROM next_sessions WHERE token_hash=? AND user_id=?',[target.token_hash,ownerId]);
}
export async function currentSessionToken(){return (await cookies()).get(cookieName)?.value;}
