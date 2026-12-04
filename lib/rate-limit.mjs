import {createHmac} from 'node:crypto';
import {query,HttpError} from './db.mjs';
export function clientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  const xReal = request.headers.get('x-real-ip');
  if (xReal) return xReal.trim();
  return 'local';
}
export async function rateLimit(request, kind, key = '') {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) throw new Error('Rate limit secret missing');
  const ip = clientIp(request);
  const window = Math.floor(Date.now() / 600000);
  const bucket = createHmac('sha256', secret).update(`${kind}:${key || ip}:${window}`).digest('hex');
  await query('INSERT INTO next_rate_limits (bucket,hits,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 20 MINUTE)) ON DUPLICATE KEY UPDATE hits=hits+1', [bucket]);
  const [row] = await query('SELECT hits FROM next_rate_limits WHERE bucket=?', [bucket]);
  if (Number(row.hits) > (kind === 'login' ? 10 : 5)) throw new HttpError(429, 'Too many attempts. Please try again in 10 minutes.');
}
