import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {optimizeImage,saveOptimizedPortfolioImage} from '../lib/image-optimization.mjs';
import {readStoredImage,listStoredPortfolioMedia} from '../lib/local-media-storage.mjs';
import {saveImageUpload} from '../lib/image-upload.mjs';
test('BE05.03 WebP resize, orientation and metadata removal',async()=>{
 const original=await sharp({create:{width:2400,height:1200,channels:3,background:'red'}}).jpeg().withMetadata({orientation:6}).toBuffer();
 const result=await optimizeImage(original);
 assert.equal(result.width,960);
 assert.equal(result.height,1920);
 const meta=await sharp(result.bytes).metadata();
 assert.equal(meta.format,'webp');
 assert.equal(meta.exif,undefined);
 assert.equal(meta.orientation,undefined);
 assert.equal(meta.icc,undefined);
 assert.equal(result.originalSize,original.length);
 assert.equal(result.optimizedSize,result.bytes.length);
});
test('BE05.03 logo alpha, no upscaling and bounded options',async()=>{
 const original=await sharp({create:{width:800,height:400,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
 const result=await optimizeImage(original,{maxDimension:512});
 assert.equal(result.width,512);assert.equal(result.height,256);
 assert.equal((await sharp(result.bytes).metadata()).hasAlpha,true);
 const small=await sharp({create:{width:32,height:24,channels:3,background:'blue'}}).png().toBuffer();
 const unchanged=await optimizeImage(small);
 assert.equal(unchanged.width,32);assert.equal(unchanged.height,24);
 for(const options of [{maxDimension:2000},{quality:100},{maxDimension:0}])await assert.rejects(optimizeImage(small,options),/settings/);
 await assert.rejects(optimizeImage(Buffer.alloc(4000001)),/Invalid image/);
 await assert.rejects(optimizeImage(Buffer.from('not an image')),/Invalid image/);
 const oversized=await sharp({create:{width:4100,height:4100,channels:3,background:'red'}}).png().toBuffer();
 await assert.rejects(optimizeImage(oversized),/safe limits/);
});
test('BE05.03 upload pipeline preserves original privately, deduplicates WebP and lists derivative',async()=>{
 const root=await mkdtemp(join(tmpdir(),'be05-opt-'));
 try{
  const original=await sharp({create:{width:800,height:400,channels:3,background:'red'}}).png().toBuffer();
  const request=()=>new Request('http://localhost',{method:'POST',headers:{'content-type':'image/png'},body:original});
  const upload=()=>saveImageUpload(request(),bytes=>saveOptimizedPortfolioImage(root,bytes,{maxDimension:512}));
  const a=await upload(),b=await upload();
  assert.equal(a.filename,b.filename);
  assert.equal(a.width,512);assert.equal(a.height,256);
  assert.equal(a.contentType,'image/webp');
  const originals=await readdir(join(root,'portfolio-originals'));
  assert.equal(originals.length,1);
  assert.deepEqual((await readStoredImage(root,'portfolio-originals',originals[0])).bytes,original);
  assert.equal((await readdir(join(root,'projects'))).length,1);
  assert.equal((await listStoredPortfolioMedia(root)).data[0].filename,a.filename);
  assert.equal((await listStoredPortfolioMedia(root)).count,1);
 }finally{await rm(root,{recursive:true,force:true});}
});
