import sharp from 'sharp';
import {recordVariant} from './media-variants.mjs';
import {MAX_MEDIA_BYTES,MediaInputError,saveStoredImage} from './local-media-storage.mjs';
import {imageExtension} from './media.mjs';

export async function optimizeImage(bytes,{maxDimension=1920,quality=85}={}){
  if(!Number.isInteger(maxDimension)||maxDimension<64||maxDimension>1920||!Number.isInteger(quality)||quality<40||quality>95)throw new MediaInputError('Invalid image optimization settings.');
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_MEDIA_BYTES||!imageExtension(bytes))throw new MediaInputError('Invalid image input.');
  try{
    const image=sharp(bytes,{limitInputPixels:16000000,failOn:'warning'});
    const meta=await image.metadata();
    if((meta.pages||1)>1)throw new Error('Animated image');
    const {data,info}=await image.rotate().resize({width:maxDimension,height:maxDimension,fit:'inside',withoutEnlargement:true}).webp({quality}).toBuffer({resolveWithObject:true});
    if(!data.length||data.length>MAX_MEDIA_BYTES)throw new Error('Output exceeds limit');
    return {bytes:data,width:info.width,height:info.height,originalSize:bytes.length,optimizedSize:data.length,savingsPercent:Math.round((1-data.length/bytes.length)*10000)/100};
  }catch{throw new MediaInputError('Unable to optimize image within safe limits.');}
}
export async function saveOptimizedPortfolioImage(root,bytes,options){
  const optimized=await optimizeImage(bytes,options);
  // Original bytes stay in a separate non-public namespace, including any metadata.
  const original=await saveStoredImage(root,'portfolio-originals',bytes);
  const media=await saveStoredImage(root,'projects',optimized.bytes);
  await recordVariant(root,media.filename,'original',original.filename);
  return {...media,originalHash:original.hash,width:optimized.width,height:optimized.height,originalSize:optimized.originalSize,optimizedSize:optimized.optimizedSize,savingsPercent:optimized.savingsPercent};
}
