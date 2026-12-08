import sharp from 'sharp';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, realpath, link, unlink, opendir, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { imageExtension } from './media.mjs';

export const MAX_MEDIA_BYTES = 4_000_000;
const categories = new Set(['projects', 'screenshots', 'covers', 'uploads', 'photos']);
const filenamePattern = /^[a-f0-9]{64}\.(jpg|png|gif|webp)$/;

export class MediaInputError extends Error {}

function storageRoot() {
  if (!process.env.MEDIA_STORAGE_ROOT) throw new Error('MEDIA_STORAGE_ROOT is required');
  return resolve(process.env.MEDIA_STORAGE_ROOT);
}

async function withDirectory(path, work) {
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    // Anchor child operations to the opened directory on Shiv even during directory renames.
    return await work(process.platform === 'linux' ? '/proc/self/fd/' + handle.fd : await realpath(path));
  } finally {
    await handle.close();
  }
}

async function inCategory(root, category, create, work) {
  if (!/^[a-z][a-z-]*$/.test(category)) throw new Error('Invalid media category');
  if (create) await mkdir(root, { recursive: true, mode: 0o750 });
  return withDirectory(root, async directory => {
    const path = directory + '/' + category;
    if (create) {
      try { await mkdir(path, { mode: 0o750 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    return withDirectory(path, work);
  });
}

function contentType(filename) {
  const extension = filename.split('.').at(-1);
  return 'image/' + (extension === 'jpg' ? 'jpeg' : extension);
}

async function readImageFile(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || !info.size || info.size > MAX_MEDIA_BYTES) throw new Error('Invalid media file');
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error('Incomplete media file');
      offset += bytesRead;
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function saveStoredImage(root, category, bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_MEDIA_BYTES) {
    throw new MediaInputError('Use an image under 4 MB.');
  }
  const extension = imageExtension(bytes);
  if (!extension) throw new MediaInputError('Use an image under 4 MB in JPEG, PNG, GIF or WebP format.');
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if ((metadata.pages || 1) > 1) throw new Error('Animated image');
    await image.raw().toBuffer();
  } catch {
    throw new MediaInputError('Use a decodable, still image no larger than 16 megapixels.');
  }

  const hash = createHash('sha256').update(bytes).digest('hex');
  const filename = hash + '.' + extension;
  await inCategory(root, category, true, async directory => {
    const destination = directory + '/' + filename;
    const temporary = directory + '/.upload-' + randomUUID();
    const handle = await open(temporary, 'wx', 0o640);
    try {
      try { await handle.writeFile(bytes); }
      finally { await handle.close(); }
      try { await link(temporary, destination); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (!(await readImageFile(destination)).equals(bytes)) throw new Error('Stored media integrity mismatch');
      }
    } finally {
      await unlink(temporary);
    }
  });
  return { category, filename, size: bytes.length, hash, contentType: contentType(filename) };
}

export async function readStoredImage(root, category, filename) {
  if (!filenamePattern.test(filename)) throw new Error('Invalid media filename');
  const bytes = await inCategory(root, category, false, directory => readImageFile(directory + '/' + filename));
  const expected = filename.split('.');
  if (createHash('sha256').update(bytes).digest('hex') !== expected[0] || imageExtension(bytes) !== expected[1]) {
    throw new Error('Stored media integrity mismatch');
  }
  return { bytes, contentType: contentType(filename) };
}

function validateCategory(category) {
  if (!categories.has(category)) throw new Error('Invalid media category');
}

export async function saveMedia(bytes, category = 'projects') {
  validateCategory(category);
  return saveStoredImage(storageRoot(), category, bytes);
}

export async function readMedia(category, filename) {
  validateCategory(category);
  return readStoredImage(storageRoot(), category, filename);
}

export function publicProjectMediaFilename(url) {
  if (typeof url !== 'string' || !url.startsWith('/api/media/projects/')) return null;
  const name = url.slice('/api/media/projects/'.length);
  return filenamePattern.test(name) ? name : null;
}

 // Inventory only the shared portfolio namespace; private gaming/photo storage stays excluded.
export async function listStoredPortfolioMedia(root,{search='',page=1,limit=24}={}){
  if(typeof search!=='string'||search.length>128||!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(limit)||limit<1||limit>100)throw new MediaInputError('Invalid media listing options.');
  const rows=[];
  let scanned=0;
  try{
    await inCategory(root,'projects',false,async directory=>{
      const entries=await opendir(directory);
      for await(const entry of entries){
        if(++scanned>20000)throw new Error('Media inventory scan limit exceeded');
        if(!entry.isFile()||!filenamePattern.test(entry.name)||!entry.name.includes(search.toLowerCase()))continue;
        let info;
        try{info=await lstat(directory+'/'+entry.name);}catch(error){if(error.code==='ENOENT')continue;throw error;}
        if(!info.isFile()||info.size<1||info.size>MAX_MEDIA_BYTES)continue;
        rows.push({category:'projects',filename:entry.name,hash:entry.name.split('.')[0],size:info.size,contentType:contentType(entry.name),modifiedAt:info.mtime.toISOString(),url:'/api/media/projects/'+entry.name});
      }
    });
  }catch(error){if(error.code!=='ENOENT')throw error;}
  rows.sort((a,b)=>b.modifiedAt.localeCompare(a.modifiedAt)||a.filename.localeCompare(b.filename));
  return {data:rows.slice((page-1)*limit,page*limit),count:rows.length,page,limit,totalBytes:rows.reduce((sum,row)=>sum+row.size,0)};
}
export async function listPortfolioMedia(options){return listStoredPortfolioMedia(storageRoot(),options);}
