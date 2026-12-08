import {createReadStream,createWriteStream,constants} from 'node:fs';
import {open,writeFile,appendFile,link,unlink} from 'node:fs/promises';
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const magic=Buffer.from('STP4GCM1');
async function keyBytes(path){
 const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const info=await file.stat();
  if(!info.isFile()||info.size!==32||(info.mode&0o077))throw Error('Private 32-byte key required');
  return await file.readFile();
 }finally{await file.close();}
}
export async function encryptToFile(input,keyPath,destination){
 const key=await keyBytes(keyPath),header=Buffer.concat([magic,randomBytes(12)]);
 try{
  await writeFile(destination,header,{flag:'wx',mode:0o600});
  const cipher=createCipheriv('aes-256-gcm',key,header.subarray(8));cipher.setAAD(header);
  await pipeline(input,cipher,createWriteStream(destination,{flags:'a'}));
  await appendFile(destination,cipher.getAuthTag());
 }finally{key.fill(0);}
}
export async function decryptToFile(source,keyPath,destination){
 const key=await keyBytes(keyPath),input=await open(source,constants.O_RDONLY|constants.O_NOFOLLOW);
 const pending=destination+'.partial-'+randomUUID();
 try{
  const info=await input.stat();
  if(!info.isFile()||info.size<36)throw Error('Invalid backup');
  const header=Buffer.alloc(20),tag=Buffer.alloc(16);
  await input.read(header,0,20,0);await input.read(tag,0,16,info.size-16);
  if(!header.subarray(0,8).equals(magic))throw Error('Unsupported backup format');
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8));decipher.setAAD(header);decipher.setAuthTag(tag);
  await pipeline(input.createReadStream({start:20,end:info.size-17,autoClose:false}),decipher,createWriteStream(pending,{flags:'wx',mode:0o600}));
  // Publish only after GCM authentication; never stream unauthenticated SQL into MySQL.
  await link(pending,destination);
 }finally{key.fill(0);await input.close();await unlink(pending).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,key,source,destination]=process.argv.slice(2);
 try{
  if(mode==='encrypt'&&key&&source&&!destination)await encryptToFile(process.stdin,key,source);
  else if(mode==='decrypt'&&key&&source&&destination)await decryptToFile(source,key,destination);
  else throw Error('Usage');
 }catch{console.error('Backup crypto did not complete; preserve originals and review the protected inputs.');process.exitCode=1;}
}
