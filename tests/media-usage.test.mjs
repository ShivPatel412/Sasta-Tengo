import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildMediaUsage,annotateMedia,loadMediaUsage} from '../lib/media-usage.mjs';
import {saveOptimizedPortfolioImage} from '../lib/image-optimization.mjs';
import {createPortfolioThumbnail} from '../lib/media-thumbnails.mjs';
import {listVariants,cachedThumbnail} from '../lib/media-variants.mjs';
import {listStoredPortfolioMedia} from '../lib/local-media-storage.mjs';
const a='a'.repeat(64)+'.webp',b='b'.repeat(64)+'.png',c='c'.repeat(64)+'.jpg';
const url=f=>'/api/media/projects/'+f;
test('BE05.05 usage references across projects experience and drafts, no foreign URL matches',()=>{
 const usage=buildMediaUsage({projects:[{id:1,image:url(a),poster:url(a),gallery:JSON.stringify([url(a),url(a),'https://foreign.example'+url(b)])}],experience:[{id:2,logo:'https://shivpatel.in'+url(a)}],drafts:[{id:3,payload:JSON.stringify({poster:url(b)})}]});
 assert.equal(usage.complete,true);
 assert.equal(annotateMedia({filename:a},usage).references.length,4);
 assert.equal(annotateMedia({filename:a},usage).usageStatus,'used');
 assert.equal(annotateMedia({filename:b},usage).usageStatus,'draft');
 assert.equal(annotateMedia({filename:c},usage).usageStatus,'potentially-unused');
 const malformed=buildMediaUsage({projects:[{id:1,gallery:'invalid'}]});
 assert.equal(annotateMedia({filename:c},malformed).usageStatus,'unknown');
});
test('BE05.05 bounded query scope marks truncated inventory incomplete',async()=>{
 const usage=await loadMediaUsage(async sql=>sql.includes('FROM projects')?Array.from({length:10001},(_,id)=>({id})):[]);
 assert.equal(usage.complete,false);
 assert.equal(annotateMedia({filename:a},usage).usageStatus,'unknown');
});
test('BE05.05 persistent original and thumbnail links and storage bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'be05-usage-'));
 try{
  const bytes=await sharp({create:{width:800,height:400,channels:3,background:'red'}}).png().toBuffer();
  const media=await saveOptimizedPortfolioImage(root,bytes);
  const thumb=await createPortfolioThumbnail(root,media.filename);
  const variants=(await listVariants(root,[media.filename])).get(media.filename);
  assert.equal(variants.originals.length,1);
  assert.deepEqual(variants.thumbnails,[thumb.filename]);
  assert.equal((await cachedThumbnail(root,media.filename)).filename,thumb.filename);
  assert.equal((await createPortfolioThumbnail(root,media.filename)).filename,thumb.filename);
  assert.equal((await readdir(join(root,'portfolio-variants'))).length,2);
  assert.equal((await listStoredPortfolioMedia(root)).totalBytes,media.size);
 }finally{await rm(root,{recursive:true,force:true});}
});
