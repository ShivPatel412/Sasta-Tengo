import {constants} from 'node:fs';
import {open,mkdir,link,unlink,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {readStoredImage} from './local-media-storage.mjs';
const valid=/^[a-f0-9]{64}\.(jpg|png|gif|webp)$/;
const kinds=new Set(['original','thumbnail']);
async function directory(root,create,work){
 const base=await open(resolve(root),constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{
  const path='/proc/self/fd/'+base.fd+'/portfolio-variants';
  if(create)await mkdir(path,{mode:0o750}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  const dir=await open(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{return await work('/proc/self/fd/'+dir.fd);}finally{await dir.close();}
 }finally{await base.close();}
}
export async function recordVariant(root,source,kind,target){
 if(!valid.test(source)||!valid.test(target)||!kinds.has(kind))throw new Error('Invalid variant reference');
 const name=source+'--'+kind+'--'+target;
 await directory(root,true,async dir=>{
  const tmp=dir+'/.variant-'+randomUUID();
  const handle=await open(tmp,'wx',0o640);await handle.close();
  try{await link(tmp,dir+'/'+name).catch(e=>{if(e.code!=='EEXIST')throw e;});}finally{await unlink(tmp);}
 });
}
export async function listVariants(root,sources){
 const wanted=new Set(sources), result=new Map();
 try{await directory(root,false,async dir=>{
  const entries=await readdir(dir,{withFileTypes:true});
  if(entries.length>60000)throw new Error('Variant inventory limit exceeded');
  for(const entry of entries){
   if(!entry.isFile())continue;
   const [source,kind,target,...extra]=entry.name.split('--');
   if(extra.length||!wanted.has(source)||!kinds.has(kind)||!valid.test(target))continue;
   const row=result.get(source)||{originals:[],thumbnails:[]};
   row[kind==='original'?'originals':'thumbnails'].push(target);
   result.set(source,row);
  }
 });}catch(e){if(e.code!=='ENOENT')throw e;}
 return result;
}
export async function cachedThumbnail(root,source){
 const row=(await listVariants(root,[source])).get(source);
 for(const target of row?.thumbnails||[]){
  try{return {filename:target,...await readStoredImage(root,'portfolio-thumbnails',target)};}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 return null;
}
