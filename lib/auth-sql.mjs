// Explicit dialect selection for modules converted during PG-06B.
// MySQL stays the default until the complete backend is accepted.
export function sqlDialect(env=process.env){
 const dialect=env.DB_DIALECT || 'mysql';
 if(!['mysql','postgres'].includes(dialect))throw new Error('Unsupported database dialect');
 return dialect;
}
export const authSql=Object.freeze({
 mysql:Object.freeze({
 admin:'SELECT u.id,u.email,u.name FROM next_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP()',
 user:'SELECT id,email,password FROM users WHERE email=? LIMIT 1',
 create:'INSERT INTO next_sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR))',
 deleteOwned:'DELETE FROM next_sessions WHERE token_hash=? AND user_id=?',
 deleteToken:'DELETE FROM next_sessions WHERE token_hash=?',
 list:'SELECT token_hash,expires_at FROM next_sessions WHERE user_id=? AND expires_at>UTC_TIMESTAMP() ORDER BY expires_at DESC',
 revokeLookup:'SELECT token_hash FROM next_sessions WHERE user_id=? AND expires_at>UTC_TIMESTAMP()',
 cleanRate:'DELETE FROM next_rate_limits WHERE expires_at<UTC_TIMESTAMP() ORDER BY expires_at LIMIT 500',
 cleanSessions:'DELETE FROM next_sessions WHERE expires_at<UTC_TIMESTAMP() ORDER BY expires_at LIMIT 500',
 rateUpsert:'INSERT INTO next_rate_limits (bucket,hits,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 20 MINUTE)) ON DUPLICATE KEY UPDATE hits=hits+1',
 rateRead:'SELECT hits FROM next_rate_limits WHERE bucket=? FOR UPDATE'
 }),
 postgres:Object.freeze({
 admin:'SELECT u.id,u.email,u.name FROM next_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>CURRENT_TIMESTAMP',
 user:'SELECT id,email,password FROM users WHERE lower(email)=lower($1::text) LIMIT 1',
 create:"INSERT INTO next_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,CURRENT_TIMESTAMP + INTERVAL '8 hours')",
 deleteOwned:'DELETE FROM next_sessions WHERE token_hash=$1 AND user_id=$2',
 deleteToken:'DELETE FROM next_sessions WHERE token_hash=$1',
 list:'SELECT token_hash,expires_at FROM next_sessions WHERE user_id=$1 AND expires_at>CURRENT_TIMESTAMP ORDER BY expires_at DESC',
 revokeLookup:'SELECT token_hash FROM next_sessions WHERE user_id=$1 AND expires_at>CURRENT_TIMESTAMP',
 cleanRate:'DELETE FROM next_rate_limits WHERE bucket IN (SELECT bucket FROM next_rate_limits WHERE expires_at<CURRENT_TIMESTAMP ORDER BY expires_at,bucket LIMIT 500 FOR UPDATE SKIP LOCKED)',
 cleanSessions:'DELETE FROM next_sessions WHERE token_hash IN (SELECT token_hash FROM next_sessions WHERE expires_at<CURRENT_TIMESTAMP ORDER BY expires_at,token_hash LIMIT 500 FOR UPDATE SKIP LOCKED)',
 rateUpsert:"INSERT INTO next_rate_limits (bucket,hits,expires_at) VALUES ($1,1,CURRENT_TIMESTAMP + INTERVAL '20 minutes') ON CONFLICT (bucket) DO UPDATE SET hits=next_rate_limits.hits+1",
 rateRead:'SELECT hits FROM next_rate_limits WHERE bucket=$1 FOR UPDATE'
 })
});
export function authStatement(name,env=process.env){
 const statement=authSql[sqlDialect(env)][name];
 if(typeof statement!=='string')throw new Error('Unknown authentication statement');
 return statement;
}
