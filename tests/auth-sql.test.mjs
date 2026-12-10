import test from 'node:test';
import assert from 'node:assert/strict';
import {authSql,authStatement,sqlDialect} from '../lib/auth-sql.mjs';
test('MySQL remains default and invalid dialect fails closed',()=>{
 assert.equal(sqlDialect({}),'mysql');
 assert.throws(()=>sqlDialect({DB_DIALECT:'other'}));
 assert.equal(authStatement('admin',{}),authSql.mysql.admin);
});
test('all authentication statements have explicit matching dialects',()=>{
 assert.deepEqual(Object.keys(authSql.mysql),Object.keys(authSql.postgres));
 for(const sql of Object.values(authSql.postgres)){
  assert.doesNotMatch(sql,/\?|UTC_TIMESTAMP|DATE_ADD|ON DUPLICATE KEY/i);
 }
});
test('session ownership and expiry preserved',()=>{
 assert.match(authSql.postgres.admin,/s.token_hash=\$1 AND s.expires_at>CURRENT_TIMESTAMP/);
 assert.match(authSql.postgres.deleteOwned,/token_hash=\$1 AND user_id=\$2/);
 assert.match(authSql.postgres.create,/INTERVAL '8 hours'/);
 assert.match(authSql.postgres.user,/lower\(email\)=lower\(\$1::text\)/);
});
test('rate limiting preserves atomic increment and bounded maintenance',()=>{
 assert.match(authSql.postgres.rateUpsert,/ON CONFLICT \(bucket\) DO UPDATE SET hits=next_rate_limits.hits\+1/);
 for(const name of ['cleanRate','cleanSessions'])assert.match(authSql.postgres[name],/LIMIT 500 FOR UPDATE SKIP LOCKED/);
});
