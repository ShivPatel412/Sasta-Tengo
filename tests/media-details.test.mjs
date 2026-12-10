import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {saveOptimizedPortfolioImage} from '../lib/image-optimization.mjs';
import {mediaDetails,mediaSummary} from '../lib/media-details.mjs';
test('BE05.06 media details validate reusable images and summary scope',async()=>{
 const root=await mkdtemp(join(tmpdir(),'be05-detail-'));
 try{
  const bytes=await sharp({create:{width:640,height:320,channels:3,background:'red'}}).png().toBuffer();
  const image=await saveOptimizedPortfolioImage(root,bytes);
  const url='/api/media/projects/'+image.filename;
  const run=async sql=>sql.includes('FROM projects')?[{id:1,poster:url}]:[];
  const detail=await mediaDetails(root,image.filename,run);
  assert.equal(detail.url,url);assert.equal(detail.width,640);assert.equal(detail.height,320);
  assert.equal(detail.usageStatus,'used');assert.equal(detail.variants.originals.length,1);
  assert.equal(detail.contentType,'image/webp');assert.equal(detail.size,image.size);
  assert.deepEqual(await mediaSummary(root,run),{count:1,totalBytes:image.size,scope:'portfolio-delivery',usageComplete:true});
  await assert.rejects(mediaDetails(root,'../secret',run),/Invalid media filename/);
  await assert.rejects(mediaDetails(root,'a'.repeat(64)+'.jpg',run),e=>e.code==='ENOENT');
 }finally{await rm(root,{recursive:true,force:true});}
});
