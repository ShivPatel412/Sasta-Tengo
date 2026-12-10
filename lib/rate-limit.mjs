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

// Bounded maintenance independent of email delivery.
let nextMaintenance=0;
let pending=null;
export async function maintainExpiredAuthRecords(run=query,now=Date.now()){
  if(pending)return pending;
  if(now<nextMaintenance)return;
  nextMaintenance=now+60000;
  pending=(async()=>{
    try{
      await run('DELETE FROM next_rate_limits WHERE expires_at<UTC_TIMESTAMP() ORDER BY expires_at LIMIT 500');
      await run('DELETE FROM next_sessions WHERE expires_at<UTC_TIMESTAMP() ORDER BY expires_at LIMIT 500');
    }catch(error){console.error('Auth maintenance failed',{category:error.code||error.name});}
  })();
  try{await pending;}finally{pending=null;}
}
const overviewReads=new Set(['master-kpis','master-search','master-activity','master-automation','master-project-overview','master-notifications']);
export function rateLimitBudget(kind){
  if(['crm-sales-read','crm-appointments-read','crm-notes-read','crm-reminders-read','crm-search','crm-analytics','md03-tasks-read','md04-projects-read','md05-experience-read','md06-gaming-read','md07-v7-read','md08-jobs-read','md09-settings-read','md10-ideas-read','md11-kb-read','md12-models-read','md15-prompts-read','md13-business-read','md14-roadmap-read','md16-server-read','md17-automation-read'].includes(kind))return 120;
  if(['crm-sales-write','crm-appointments-write','crm-reminders-write','crm-csv'].includes(kind))return 30;
  if(['crm-sales-stage','crm-notes-write','md03-tasks-write','md04-projects-write','md05-experience-write','md06-gaming-write','md08-jobs-write','md09-settings-write','md10-ideas-write','md11-kb-write','md12-models-write','md15-prompts-write','md13-business-write','md14-roadmap-write','md16-server-write','md17-automation-write'].includes(kind))return 60;
  return kind==='login'?10:overviewReads.has(kind)?120:kind==='master-notification-read'?30:5;}
export async function rateLimit(request, kind, key = '') {
  const secret = process.env.RATE_LIMIT_SECRET;
  if (!secret || secret.length < 32) throw new Error('Rate limit secret missing');
  if(process.env.MIGRATION_READ_ONLY==='0')await maintainExpiredAuthRecords();
  const window = Math.floor(Date.now() / 600000);
  const bucket = createHmac('sha256', secret).update(`${kind}:${key || clientIp(request)}:${window}`).digest('hex');
  const hits = await transaction(async connection => {
    await query('INSERT INTO next_rate_limits (bucket,hits,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 20 MINUTE)) ON DUPLICATE KEY UPDATE hits=hits+1', [bucket], connection);
    const [row] = await query('SELECT hits FROM next_rate_limits WHERE bucket=? FOR UPDATE', [bucket], connection);
    return Number(row.hits);
  });
  if (hits > rateLimitBudget(kind)) throw new HttpError(429, 'Too many attempts. Please try again in 10 minutes.');
}
