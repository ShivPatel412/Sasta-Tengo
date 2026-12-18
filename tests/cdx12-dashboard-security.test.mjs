import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {framingCursor,parseFramingCursor,validatePreviewBytes} from '../lib/v7-framing.mjs';
import {sameOrigin} from '../lib/auth.mjs';
import {feedAuth} from '../lib/control-feed.mjs';
import {body,HttpError,handle} from '../lib/db.mjs';
test('composite pagination preserves same candidate IDs from distinct sources',()=>{
 const a='a'.repeat(64),b='b'.repeat(64),cursor=framingCursor('same',a);
 const [id,source]=parseFramingCursor(cursor),rows=[['same',a],['same',b],['third',a]];
 assert.deepEqual(rows.filter(([c,s])=>c>id||(c===id&&s>source)),[['same',b],['third',a]]);
 assert.deepEqual(parseFramingCursor('legacy'),['legacy','~']);
});
test('cursor rejects oversized and malformed input',()=>{for(const x of ['v1.bad','/'.repeat(513),'../../secret',framingCursor('same','wrong')])assert.throws(()=>parseFramingCursor(x));});
test('malformed raster magic is insufficient for asset ingestion',async()=>{await assert.rejects(validatePreviewBytes(Buffer.from([255,216]),'image/jpeg'));});
test('registered raster MIME must match actual bytes',async()=>{const png=await sharp({create:{width:1,height:1,channels:3,background:'white'}}).png().toBuffer();await validatePreviewBytes(png,'image/png');await assert.rejects(validatePreviewBytes(png,'image/jpeg'));});
test('Origin is mandatory, exact, and rejects cross-site requests',()=>{
 const previous=process.env.APP_ORIGIN;process.env.APP_ORIGIN='https://www.shivpatel.in';
 try{for(const headers of [{},{origin:'null'},{origin:'https://evil.test'},{origin:'https://www.shivpatel.in.evil.test'},{origin:'https://www.shivpatel.in','sec-fetch-site':'cross-site'}])assert.throws(()=>sameOrigin(new Request('https://www.shivpatel.in/api/admin/test',{headers})));
 sameOrigin(new Request('https://www.shivpatel.in/api/admin/test',{headers:{origin:'https://www.shivpatel.in'}}));}finally{if(previous===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=previous;}
});
test('collector rejects missing, changed and truncated bearer credentials',()=>{
 const key='isolated-fixture-secret-which-is-not-a-real-key';
 for(const auth of ['', 'Bearer '+key.slice(1),'Bearer '+key+'x'])assert.throws(()=>feedAuth(new Request('https://example.test',{headers:{authorization:auth}}),{CONTROL_ROOM_PUSH_KEY:key}));
 feedAuth(new Request('https://example.test',{headers:{authorization:'Bearer '+key}}),{CONTROL_ROOM_PUSH_KEY:key});
});
test('streaming JSON body enforces size, media type and malformed JSON',async()=>{
 await assert.rejects(body(new Request('https://example.test',{method:'POST',headers:{'content-type':'text/plain'},body:'{}'})),e=>e.status===415);
 await assert.rejects(body(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:'{'})),e=>e.status===400);
 await assert.rejects(body(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({a:'x'.repeat(50)})}),16),e=>e.status===413);
});
test('generic errors are sanitized',async()=>{const original=console.error;console.error=()=>{};try{const r=await handle(()=>{throw new Error('isolated-secret-marker');});assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/isolated-secret-marker/);}finally{console.error=original;}});
import {authStatement} from '../lib/auth-sql.mjs';
test('session utility checks expiry, server-owned administrator and fresh tokens',async()=>{
 const source=await readFile(new URL('../lib/auth.mjs',import.meta.url),'utf8');const sqlSource=await readFile(new URL('../lib/auth-sql.mjs',import.meta.url),'utf8');for(const guard of ['rows[0].email.toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase()','randomBytes(32)','httpOnly: true',"sameSite: 'strict'"])assert.equal(source.includes(guard),true);assert.equal(sqlSource.includes('expires_at>UTC_TIMESTAMP()'),true);assert.equal(sqlSource.includes('expires_at>CURRENT_TIMESTAMP'),true);
});

import vm from 'node:vm';
import {createHash} from 'node:crypto';
async function isolatedAdmin(token,rows){
 const text=await readFile(new URL('../lib/auth.mjs',import.meta.url),'utf8');
 const calls=[];
 const module=vm.runInNewContext(text.replace(/^import .*;\r?$/gm,'').replace(/\bexport /g,'')+'\n({admin})',{
  authStatement,createHash,HttpError,process:{env:{ADMIN_EMAIL:'owner@example.invalid'}},cookies:async()=>({get:()=>token===undefined?undefined:{value:token}}),query:async(sql,values)=>{calls.push({sql,values});return rows;}
 });return {run:module.admin,calls};
}
test('actual admin function rejects missing and invalid sessions before database access',async()=>{
 for(const token of [undefined,'wrong','x'.repeat(64)]){const a=await isolatedAdmin(token,[]);await assert.rejects(a.run(),e=>e.status===401);assert.equal(a.calls.length,0);}
});
test('actual admin function rejects expired/unmatched and non-admin database sessions',async()=>{
 for(const rows of [[],[{id:2,email:'viewer@example.invalid'}]]){const a=await isolatedAdmin('a'.repeat(64),rows);await assert.rejects(a.run(),e=>e.status===401);assert.equal(a.calls.length,1);assert.equal(a.calls[0].sql.includes('expires_at>UTC_TIMESTAMP()'),true);assert.match(a.calls[0].values[0],/^[a-f0-9]{64}$/);}
});
test('actual admin identity comes from authenticated server row',async()=>{
 const row={id:3,email:'owner@example.invalid',name:'Isolated owner'};const a=await isolatedAdmin('a'.repeat(64),[row]);assert.deepEqual(await a.run(),row);
});
