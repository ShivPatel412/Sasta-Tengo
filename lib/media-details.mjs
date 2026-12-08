import sharp from 'sharp';
import {readStoredImage,publicProjectMediaFilename,MediaInputError,listStoredPortfolioMedia} from './local-media-storage.mjs';
import {loadMediaUsage,annotateMedia} from './media-usage.mjs';
import {listVariants} from './media-variants.mjs';
import {portfolioThumbnailUrl} from './media-thumbnails.mjs';
export async function mediaDetails(root,filename,run){
 const url='/api/media/projects/'+filename;
 if(publicProjectMediaFilename(url)!==filename)throw new MediaInputError('Invalid media filename.');
 const {bytes,contentType}=await readStoredImage(root,'projects',filename);
 const meta=await sharp(bytes,{limitInputPixels:16000000,failOn:'warning'}).metadata();
 const [usage,variants]=await Promise.all([loadMediaUsage(run),listVariants(root,[filename])]);
 return {...annotateMedia({filename,url,size:bytes.length,contentType,width:meta.width,height:meta.height},usage),usageComplete:usage.complete,variants:variants.get(filename)||{originals:[],thumbnails:[]},thumbnailUrl:portfolioThumbnailUrl(filename)};
}
export async function mediaSummary(root,run){
 const [inventory,usage]=await Promise.all([listStoredPortfolioMedia(root,{limit:1}),loadMediaUsage(run)]);
 return {count:inventory.count,totalBytes:inventory.totalBytes,scope:'portfolio-delivery',usageComplete:usage.complete};
}
