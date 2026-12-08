import test from 'node:test';
import assert from 'node:assert/strict';
import { contactSchema, requestSchema, projectSchema, experienceSchema, serialize } from '../lib/validation.mjs';
import { sameOrigin } from '../lib/auth.mjs';
import { clientIp } from '../lib/rate-limit.mjs';
import { assertWritable, body, transaction, withDatabase } from '../lib/db.mjs';
import { imageExtension } from '../lib/media.mjs';
test('contact accepts expected fields and rejects privilege fields and excessive messages', () => {
  const input = { name:'Jane', email:'jane@example.com', subject:'Website', message:'Hello' };
  assert.equal(contactSchema.parse(input).name, 'Jane');
  assert.equal(contactSchema.safeParse({ ...input,is_read:true }).success,false);
  assert.equal(contactSchema.safeParse({ ...input,message:'x'.repeat(5001) }).success,false);
});
test('project requests preserve all wizard answers and require consent', () => {
  const input = { service:'Web',projectType:'New',description:'A shop',budget:'1000',timeline:'1 month',fullName:'Jane',email:'jane@example.com',phone:'123',country:'India',confirmed:true,features:['Checkout'],assets:['Logo'] };
  assert.deepEqual(requestSchema.parse(input).features,['Checkout']);
  assert.equal(requestSchema.safeParse({...input,confirmed:false}).success,false);
  assert.equal(requestSchema.safeParse({...input,existingUrl:'mailto:fixture@example.invalid'}).success,false);
});
test('project edits preserve media arrays and reject unsafe URLs and traversal', () => {
  const input = { title:'Portfolio',description:'Demo',category:'web',technologies:['React'],gallery:['projects/photo.webp'] };
  assert.deepEqual(projectSchema.parse(input).gallery,['projects/photo.webp']);
  assert.equal(projectSchema.safeParse({...input,live_url:'mailto:fixture@example.invalid'}).success,false);
  assert.equal(projectSchema.safeParse({...input,poster:'projects/../fixture.png'}).success,false);
});
test('Laravel JSON and boolean casts and public media URLs remain compatible', () => {
  const row = serialize({ id:'9007199254740993',poster:'projects/a.jpg',gallery:'["projects/b.jpg","https://blob.example/c.jpg"]',technologies:'["Next.js"]',is_featured:0 },'projects','https://media.example/storage/');
  assert.equal(row.id,'9007199254740993');
  assert.equal(row.is_featured,false);
  assert.equal(row.poster_url,'https://media.example/storage/projects/a.jpg');
  assert.equal(row.gallery_urls[1],'https://blob.example/c.jpg');
});
test('experience chronology is validated', () => {
  assert.equal(experienceSchema.safeParse({title:'Dev',company:'Acme',description:'Build',start_date:'2026-10-01',end_date:'2026-09-01'}).success,false);
});
test('admin mutations reject absent or foreign origins', () => {
  process.env.APP_ORIGIN = 'https://shivpatel.in';
  assert.throws(() => sameOrigin(new Request('https://shivpatel.in/api/admin/projects')), /Origin/);
  assert.throws(() => sameOrigin(new Request('https://shivpatel.in/api/admin/projects',{headers:{origin:'https://evil.example'}})), /Origin/);
  assert.throws(() => sameOrigin(new Request('https://shivpatel.in/api/admin/projects',{headers:{origin:'https://shivpatel.in','sec-fetch-site':'cross-site'}})), /Cross-site/);
  sameOrigin(new Request('https://shivpatel.in/api/admin/projects',{headers:{origin:'https://shivpatel.in','sec-fetch-site':'same-origin'}}));
});
test('client IP uses only a valid Cloudflare address when trust is explicit', () => {
  const request = headers => new Request('http://localhost', { headers });
  const trusted = {TRUST_CF_CONNECTING_IP:'1'};
  const allHeaders = {'cf-connecting-ip':'203.0.113.195','x-forwarded-for':'198.51.100.1','x-real-ip':'198.51.100.2'};
  assert.equal(clientIp(request(allHeaders), {}), 'local');
  assert.equal(clientIp(request(allHeaders), trusted), '203.0.113.195');
  assert.equal(clientIp(request({'cf-connecting-ip':'2001:0db8::000a'}), trusted), '2001:db8::a');
  assert.equal(clientIp(request({'cf-connecting-ip':'203.0.113.195, 198.51.100.1'}), trusted), 'local');
  assert.equal(clientIp(request({'x-forwarded-for':'198.51.100.22','x-real-ip':'198.51.100.33'}), trusted), 'local');
});
test('transaction returns a healthy connection or discards it if rollback fails', async () => {
  for (const rollbackFails of [false,true]) {
    const calls=[];
    const failure=new Error('work failed');
    const connection={
      async beginTransaction(){calls.push('begin');},
      async rollback(){calls.push('rollback');if(rollbackFails)throw new Error('rollback failed');},
      release(){calls.push('release');},
      destroy(){calls.push('destroy');}
    };
    await assert.rejects(withDatabase({getConnection:async()=>connection},()=>transaction(()=>{
      throw failure;
    })), error=>error===failure);
    assert.deepEqual(calls,['begin','rollback',rollbackFails?'destroy':'release']);
  }
});
test('writes are denied unless explicitly enabled', () => {
  delete process.env.MIGRATION_READ_ONLY; assert.throws(assertWritable,/review mode/);
  process.env.MIGRATION_READ_ONLY='1'; assert.throws(assertWritable,/review mode/);
  process.env.MIGRATION_READ_ONLY='0'; assertWritable(); delete process.env.MIGRATION_READ_ONLY;
});
test('request parsing enforces a streaming size limit and valid JSON', async () => {
  const request = value => new Request('http://localhost',{method:'POST',headers:{'Content-Type':'application/json'},body:value});
  await assert.rejects(() => body(request('x'.repeat(300)),20), /too large/);
  await assert.rejects(() => body(request('{')), /Invalid JSON/);
  assert.deepEqual(await body(request('{"ok":true}')),{ok:true});
});
test('upload accepts image signatures and rejects disguised executable/SVG input', () => {
  assert.equal(imageExtension(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')),null);
  assert.equal(imageExtension(Buffer.from('RIFF1234WEBPabc')),'webp');
  assert.equal(imageExtension(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])),'png');
});

test('active session references are owner scoped and never expose token hashes',async()=>{
 const {listSessions,revokeSession}=await import('../lib/auth.mjs');
 const {createHash}=await import('node:crypto');
 const token='a'.repeat(64), current=createHash('sha256').update(token).digest('hex'), other='b'.repeat(64);
 const calls=[];
 const run=async(sql,args)=>{calls.push([sql,args]);return sql.startsWith('SELECT')?[{token_hash:current,expires_at:'2026-12-09 00:00:00'},{token_hash:other,expires_at:'2026-12-09 00:00:00'}]:{affectedRows:1}};
 const sessions=await listSessions(7,token,run);
 assert.equal(sessions[0].current,true);
 assert.equal(sessions[1].current,false);
 assert.notEqual(sessions[0].id,current);
 assert.equal(JSON.stringify(sessions).includes(other),false);
 await assert.rejects(revokeSession(7,sessions[0].id,token,run),e=>e.status===409);
 await assert.rejects(revokeSession(7,'c'.repeat(64),token,run),e=>e.status===404);
 await revokeSession(7,sessions[1].id,token,run);
 assert.deepEqual(calls.at(-1)[1],[other,7]);
 assert.match(calls.at(-1)[0],/user_id=\?/);
});

test('expired auth maintenance is bounded and throttled independently of mail',async()=>{
 const {maintainExpiredAuthRecords}=await import('../lib/rate-limit.mjs');
 const calls=[];
 const run=async(sql)=>{calls.push(sql);};
 await Promise.all([maintainExpiredAuthRecords(run,100000),maintainExpiredAuthRecords(run,100000)]);
 await maintainExpiredAuthRecords(run,100001);
 assert.equal(calls.length,2);
 for(const sql of calls)assert.match(sql,/WHERE expires_at<UTC_TIMESTAMP\(\) ORDER BY expires_at LIMIT 500/);
 await maintainExpiredAuthRecords(run,160001);
 assert.equal(calls.length,4);
});
