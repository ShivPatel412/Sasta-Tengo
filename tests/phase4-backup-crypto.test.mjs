import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';
import {encryptToFile,decryptToFile} from '../scripts/phase4/backup-crypto.mjs';
test('prepared backup codec authenticates, rejects tampering and never overwrites outputs',async()=>{
 const root=await mkdtemp(join(tmpdir(),'phase4-crypto-'));
 try{
  const key=join(root,'key');await writeFile(key,randomBytes(32),{mode:0o600});
  const archive=join(root,'archive'),output=join(root,'output');
  await encryptToFile(Readable.from(['synthetic backup']),key,archive);
  await decryptToFile(archive,key,output);assert.equal(await readFile(output,'utf8'),'synthetic backup');
  await assert.rejects(decryptToFile(archive,key,output));
  const bytes=await readFile(archive);bytes[bytes.length-1]^=1;await writeFile(join(root,'tampered'),bytes);
  await assert.rejects(decryptToFile(join(root,'tampered'),key,join(root,'rejected')));
  await assert.rejects(access(join(root,'rejected')));
 }finally{await rm(root,{recursive:true,force:true});}
});
