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

test('BE05.02 media inventory safely lists and paginates only portfolio files',async()=>{
 const {mkdtemp,writeFile,mkdir,symlink,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {saveStoredImage,listStoredPortfolioMedia}=await import('../lib/local-media-storage.mjs');
 const {default:sharp}=await import('sharp');
 const root=await mkdtemp(join(tmpdir(),'be05-library-'));
 try{
  assert.deepEqual(await listStoredPortfolioMedia(root),{data:[],count:0,page:1,limit:24,totalBytes:0});
  const bytes=await sharp({create:{width:10,height:10,channels:3,background:'red'}}).png().toBuffer();
  const a=await saveStoredImage(root,'projects',bytes);
  const b=await saveStoredImage(root,'projects',await sharp({create:{width:10,height:10,channels:3,background:'blue'}}).jpeg().toBuffer());
  await saveStoredImage(root,'photos',bytes);
  await writeFile(join(root,'projects','not-media.txt'),'ignored');
  await symlink(join(root,'projects',a.filename),join(root,'projects','f'.repeat(64)+'.png'));
  await writeFile(join(root,'projects','e'.repeat(64)+'.png'),Buffer.alloc(4000001));
  const first=await listStoredPortfolioMedia(root,{limit:1});
  const second=await listStoredPortfolioMedia(root,{limit:1,page:2});
  assert.equal(first.count,2);
  assert.equal(second.count,2);
  assert.notEqual(first.data[0].filename,second.data[0].filename);
  const found=await listStoredPortfolioMedia(root,{search:a.hash.slice(0,12)});
  assert.equal(found.count,1);
  assert.equal(found.data[0].url,'/api/media/projects/'+a.filename);
  assert.equal(found.data[0].size,bytes.length);
  assert.equal(found.data[0].contentType,'image/png');
  assert.equal((await listStoredPortfolioMedia(root,{search:'.jpg'})).data[0].filename,b.filename);
  await assert.rejects(listStoredPortfolioMedia(root,{limit:101}),/Invalid media listing/);
  await assert.rejects(listStoredPortfolioMedia(root,{search:'x'.repeat(129)}),/Invalid media listing/);
 }finally{await rm(root,{recursive:true,force:true});}
});
