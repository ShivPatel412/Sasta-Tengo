import test from 'node:test';
import assert from 'node:assert/strict';
import {localProjectImage,saveLocalProjectImage} from '../lib/project-media.mjs';
import {serialize} from '../lib/validation.mjs';

test('local project media refuses traversal, non-image bytes and oversized content',async()=>{
  for(const file of ['../.env.local','%2e%2e/config.json','a'.repeat(64)+'.svg'])await assert.rejects(localProjectImage(file),/Not found/);
  await assert.rejects(saveLocalProjectImage(Buffer.from('<svg>not an image</svg>')),/image under/);
  await assert.rejects(saveLocalProjectImage(Buffer.alloc(4_000_001)),/image under/);
});
test('local project media stays on its authenticated route when existing project records are serialized',()=>{
  const poster='/api/admin/project-media/'+'a'.repeat(64)+'.jpg';
  const row=serialize({poster,gallery:JSON.stringify([poster])},'projects');
  assert.equal(row.poster_url,poster);assert.deepEqual(row.gallery_urls,[poster]);
});

test('BE05 stored images reject corrupted bytes and mismatched filename extension',async()=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {saveStoredImage,readStoredImage}=await import('../lib/local-media-storage.mjs');
 const {default:sharp}=await import('sharp');
 const root=await mkdtemp(join(tmpdir(),'be05-media-'));
 try{
  const bytes=await sharp({create:{width:12,height:12,channels:3,background:'red'}}).png().toBuffer();
  const image=await saveStoredImage(root,'projects',bytes);
  assert.deepEqual((await readStoredImage(root,'projects',image.filename)).bytes,bytes);
  const duplicate=await saveStoredImage(root,'projects',bytes);
  assert.equal(duplicate.filename,image.filename);
  const wrong=image.hash+'.jpg';
  await writeFile(join(root,'projects',wrong),bytes);
  await assert.rejects(readStoredImage(root,'projects',wrong),/integrity mismatch/);
  await writeFile(join(root,'projects',image.filename),Buffer.alloc(bytes.length,1));
  await assert.rejects(readStoredImage(root,'projects',image.filename),/integrity mismatch/);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('BE05 upload rejects invalid declared lengths and mismatched image MIME',async()=>{
 const {saveImageUpload}=await import('../lib/image-upload.mjs');
 const {default:sharp}=await import('sharp');
 const bytes=await sharp({create:{width:12,height:12,channels:3,background:'red'}}).png().toBuffer();
 const request=(headers)=>new Request('http://localhost',{method:'POST',headers,body:bytes});
 const save=()=>assert.fail('invalid upload reached storage');
 for(const length of ['-1','NaN','4000001'])await assert.rejects(saveImageUpload(request({'content-type':'image/png','content-length':length}),save),e=>e.status===413);
 await assert.rejects(saveImageUpload(request({'content-type':'image/jpeg'}),save),e=>e.status===415);
 assert.deepEqual(await saveImageUpload(request({'content-type':'image/png'}),async b=>b),bytes);
});
