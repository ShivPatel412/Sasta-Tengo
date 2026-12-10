import sharp from 'sharp';
import {recordVariant,cachedThumbnail} from './media-variants.mjs';
import {optimizeImage} from './image-optimization.mjs';
import {readStoredImage,saveStoredImage,MediaInputError} from './local-media-storage.mjs';

export const THUMBNAIL_SETTINGS=Object.freeze({maxDimension:320,quality:75});
const valid=/^[a-f0-9]{64}\.(jpg|png|gif|webp)$/;
const pending=new Map();
export async function createPortfolioThumbnail(root,filename){
  if(typeof filename!=='string'||!valid.test(filename))throw new MediaInputError('Invalid media filename.');
  const key=JSON.stringify([root,filename]);
  if(pending.has(key))return pending.get(key);
  if(pending.size>=4)throw new Error('Thumbnail processing busy');
  const work=(async()=>{
    const original=await readStoredImage(root,'projects',filename);
    const cached=await cachedThumbnail(root,filename);
    if(cached){const meta=await sharp(cached.bytes).metadata();return {filename:cached.filename,contentType:cached.contentType,size:cached.bytes.length,width:meta.width,height:meta.height};}
    const optimized=await optimizeImage(original.bytes,THUMBNAIL_SETTINGS);
    const thumbnail=await saveStoredImage(root,'portfolio-thumbnails',optimized.bytes);
    await recordVariant(root,filename,'thumbnail',thumbnail.filename);
    return {...thumbnail,width:optimized.width,height:optimized.height};
  })();
  pending.set(key,work);
  try{return await work;}finally{pending.delete(key);}
}
export function portfolioThumbnailUrl(filename){
  if(typeof filename!=='string'||!valid.test(filename))throw new MediaInputError('Invalid media filename.');
  return '/api/admin/media-library/thumbnail/'+filename;
}
