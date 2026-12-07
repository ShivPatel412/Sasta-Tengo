import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {query,transaction,HttpError} from './db.mjs';

export function clientIp(request, env = process.env) {
  // Enable only when the origin is reachable through a proxy that overwrites this header.
  if (env.TRUST_CF_CONNECTING_IP !== '1') return 'local';
  const address = request.headers.get('cf-connecting-ip')?.trim();
  if (!address) return 'local';
  if (isIP(address) === 4) return address;
  if (isIP(address) === 6 && !address.includes('%')) return new URL('http://[' + address + ']').hostname.slice(1,-1);
  return 'local';
}

export async function rateLimit(request, kind, key = '') {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) throw new Error('Rate limit secret missing');
  const window = Math.floor(Date.now() / 600000);
  const bucket = createHmac('sha256', secret).update(`${kind}:${key || clientIp(request)}:${window}`).digest('hex');
  const hits = await transaction(async connection => {
    await query('INSERT INTO next_rate_limits (bucket,hits,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 20 MINUTE)) ON DUPLICATE KEY UPDATE hits=hits+1', [bucket], connection);
    const [row] = await query('SELECT hits FROM next_rate_limits WHERE bucket=? FOR UPDATE', [bucket], connection);
    return Number(row.hits);
  });
  if (hits > (kind === 'login' ? 10 : 5)) throw new HttpError(429, 'Too many attempts. Please try again in 10 minutes.');
}
