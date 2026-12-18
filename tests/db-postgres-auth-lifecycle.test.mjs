import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHmac,createHash} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {query,closePostgresDatabase} from '../lib/db.mjs';
import {admin,signIn,signOut,listSessions,revokeSession,rateLimit} from '../lib/auth.mjs';

function jar(){
 const items=new Map();
 return {get:k=>items.get(k),set:(k,value,options)=>items.set(k,{value,options}),delete:k=>items.delete(k)};
}
test('staging authentication lifecycle and concurrent login rate limit',{
 skip:process.env.PG06B_LIFECYCLE!=='1',timeout:90000
},async()=>{
 // Fail closed before touching any data. Do not run against the production schema.
 assert.equal(process.env.DB_DIALECT,'postgres');
 assert.equal(process.env.PG_MIGRATION_STAGING,'1');
 assert.equal(process.env.PGAPP_SCHEMA,'sasta_pg05_val');
 assert.equal(process.env.PGDATABASE,'sasta_tengo');
 assert.equal(process.env.PGUSER,'sasta_pg_runtime');
 assert.equal(process.env.MIGRATION_READ_ONLY,'1'); // skip broad expiry maintenance
 const suffix=randomBytes(16).toString('hex');
 const email='pg06b-'+suffix+'@example.invalid';
 const password=randomBytes(24).toString('hex');
 const secret=randomBytes(32).toString('hex');
 const oldAdmin=process.env.ADMIN_EMAIL,oldSecret=process.env.RATE_LIMIT_SECRET;
 process.env.ADMIN_EMAIL=email;process.env.RATE_LIMIT_SECRET=secret;
 const key='pg06b-'+suffix;
 const hash=t=>createHash('sha256').update(t).digest('hex');
 const bucket=w=>createHmac('sha256',secret).update('login:'+key+':'+w).digest('hex');
 let id,firstWindow,lastWindow,verified=false;
 try {
  const [info]=await query("SELECT current_user AS username,current_database() AS db,current_schemas(false)::text AS schemas");
  assert.equal(info.username,'sasta_pg_runtime');
  assert.equal(info.db,'sasta_tengo');
  assert.equal(info.schemas,'{pg_catalog,sasta_pg05_val}');
  verified=true;
  const [user]=await query('INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',['PG06B synthetic',email,await bcrypt.hash(password,10)]);
  id=user.id;
  const a=jar(),b=jar();
  await assert.rejects(signIn(email,'wrong',()=>a),e=>e.status===401);
  assert.equal(a.get('shiv_admin'),undefined);
  await signIn(email.toUpperCase(),password,()=>a);
  const tokenA=a.get('shiv_admin').value;
  const opts=a.get('shiv_admin').options;
  assert.equal(opts.httpOnly,true);assert.equal(opts.sameSite,'strict');assert.equal(opts.maxAge,28800);
  if(process.env.NODE_ENV==='production')assert.equal(opts.secure,true);
  assert.equal((await admin(()=>a)).id,id);
  const [saved]=await query('SELECT token_hash, expires_at > CURRENT_TIMESTAMP AS active FROM next_sessions WHERE user_id=$1',[id]);
  assert.equal(saved.token_hash,hash(tokenA));assert.equal(saved.active,true);
  await signIn(email,password,()=>b);
  const tokenB=b.get('shiv_admin').value;
  assert.notEqual(tokenA,tokenB);
  let sessions=await listSessions(id,tokenA);
  assert.equal(sessions.length,2);
  assert.equal(sessions.filter(s=>s.current).length,1);
  assert.ok(sessions.every(s=>![tokenA,tokenB,hash(tokenA),hash(tokenB)].includes(s.id)));
  const current=sessions.find(s=>s.current),other=sessions.find(s=>!s.current);
  await assert.rejects(revokeSession(id,current.id,tokenA),e=>e.status===409);
  await revokeSession(id,other.id,tokenA);
  await assert.rejects(admin(()=>b),e=>e.status===401);
  await signIn(email,password,()=>a); // rotate current session
  assert.notEqual(a.get('shiv_admin').value,tokenA);
  assert.equal((await query('SELECT token_hash FROM next_sessions WHERE token_hash=$1',[hash(tokenA)])).length,0);
  await signOut(()=>a);
  assert.equal(a.get('shiv_admin'),undefined);
  assert.equal((await listSessions(id,null)).length,0);
  await assert.rejects(admin(()=>a),e=>e.status===401);
  console.log('PASS: login, password rejection, cookies, session hashing, listing, revocation, rotation, logout');
  firstWindow=Math.floor(Date.now()/600000);
  const results=await Promise.allSettled(Array.from({length:14},()=>rateLimit(new Request('http://localhost/'),'login',key)));
  lastWindow=Math.floor(Date.now()/600000);
  assert.equal(lastWindow,firstWindow,'Rate-limit window changed; rerun test');
  assert.equal(results.filter(x=>x.status==='fulfilled').length,10);
  const rejected=results.filter(x=>x.status==='rejected');
  assert.equal(rejected.length,4);
  assert.ok(rejected.every(x=>x.reason.status===429));
  const [row]=await query('SELECT hits FROM next_rate_limits WHERE bucket=$1',[bucket(firstWindow)]);
  assert.equal(Number(row.hits),14);
  console.log('PASS: 14 concurrent login attempts; 10 accepted, 4 rejected, 14 hits recorded');
 }finally{
  try{
   if(verified){
    if(id){await query('DELETE FROM next_sessions WHERE user_id=$1',[id]);await query('DELETE FROM users WHERE id=$1 AND email=$2',[id,email]);}
    if(firstWindow!==undefined){for(let w=firstWindow;w<=(lastWindow??Math.floor(Date.now()/600000));w++)await query('DELETE FROM next_rate_limits WHERE bucket=$1',[bucket(w)]);}
    const [left]=await query('SELECT count(*)::int AS n FROM users WHERE email=$1',[email]);assert.equal(left.n,0);
    console.log('PASS: synthetic user, sessions and rate buckets cleaned up');
   }
  }finally{
   if(oldAdmin===undefined)delete process.env.ADMIN_EMAIL;else process.env.ADMIN_EMAIL=oldAdmin;
   if(oldSecret===undefined)delete process.env.RATE_LIMIT_SECRET;else process.env.RATE_LIMIT_SECRET=oldSecret;
   await closePostgresDatabase();
  }
 }
});
