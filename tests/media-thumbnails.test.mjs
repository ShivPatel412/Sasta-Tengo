import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {mkdtemp,rm,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {saveStoredImage,readStoredImage,listStoredPortfolioMedia} from '../lib/local-media-storage.mjs';
import {createPortfolioThumbnail,portfolioThumbnailUrl} from '../lib/media-thumbnails.mjs';
test('BE05.04 thumbnail generation preserves source and reuses identical content across concurrent and repeated requests',async()=>{
 const root=await mkdtemp(join(tmpdir(),'be05-thumb-'));
 try{
  const original=await sharp({create:{width:800,height:400,channels:4,background:{r:255,g:0,b:0,alpha:0.5}}}).png().toBuffer();
  const src=await saveStoredImage(root,'projects',original);
  const results=await Promise.all(Array.from({length:8},()=>createPortfolioThumbnail(root,src.filename)));
  assert.equal(new Set(results.map(r=>r.filename)).size,1);
  const result=results[0];
  assert.equal(result.width,320);assert.equal(result.height,160);
  const thumb=await readStoredImage(root,'portfolio-thumbnails',result.filename);
  assert.equal(thumb.contentType,'image/webp');
  assert.equal((await sharp(thumb.bytes).metadata()).hasAlpha,true);
  assert.deepEqual((await readStoredImage(root,'projects',src.filename)).bytes,original);
  assert.equal((await createPortfolioThumbnail(root,src.filename)).filename,result.filename);
  assert.equal((await readdir(join(root,'portfolio-thumbnails'))).length,1);
  assert.equal((await listStoredPortfolioMedia(root)).count,1);
  assert.equal(portfolioThumbnailUrl(src.filename),'/api/admin/media-library/thumbnail/'+src.filename);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('BE05.04 thumbnail generation rejects traversal, missing and corrupted source; no upscaling',async()=>{
 const root=await mkdtemp(join(tmpdir(),'be05-thumb-'));
 try{
  for(const file of ['../secret','a'.repeat(64)+'.svg'])await assert.rejects(createPortfolioThumbnail(root,file),/Invalid media filename/);
  await assert.rejects(createPortfolioThumbnail(root,'a'.repeat(64)+'.jpg'),e=>e.code==='ENOENT');
  const src=await saveStoredImage(root,'projects',await sharp({create:{width:32,height:16,channels:3,background:'red'}}).png().toBuffer());
  const thumb=await createPortfolioThumbnail(root,src.filename);
  assert.equal(thumb.width,32);assert.equal(thumb.height,16);
  await writeFile(join(root,'projects',src.filename),Buffer.alloc(20));
  await assert.rejects(createPortfolioThumbnail(root,src.filename),/integrity mismatch/);
 }finally{await rm(root,{recursive:true,force:true});}
});
