import {admin} from '../../../../lib/auth.mjs';
import {handle,HttpError,pageNumber,query} from '../../../../lib/db.mjs';
import {listPortfolioMedia,MediaInputError} from '../../../../lib/local-media-storage.mjs';
import {portfolioThumbnailUrl} from '../../../../lib/media-thumbnails.mjs';
import {loadMediaUsage,annotateMedia} from '../../../../lib/media-usage.mjs';
import {listVariants} from '../../../../lib/media-variants.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){
 return handle(async()=>{
  await admin();
  if(!process.env.MEDIA_STORAGE_ROOT)throw new HttpError(503,'Media storage is not configured.');
  const params=new URL(request.url).searchParams;
  const search=params.get('search')||'';
  const page=pageNumber(params.get('page'));
  const limit=params.has('limit')?Number(params.get('limit')):24;
  try{const [result,usage]=await Promise.all([listPortfolioMedia({search,page,limit}),loadMediaUsage(query)]);const variants=await listVariants(process.env.MEDIA_STORAGE_ROOT,result.data.map(row=>row.filename));return Response.json({...result,usageComplete:usage.complete,data:result.data.map(row=>({...annotateMedia(row,usage),variants:variants.get(row.filename)||{originals:[],thumbnails:[]},thumbnailUrl:portfolioThumbnailUrl(row.filename)}))},{headers:{'Cache-Control':'private, no-store'}});}
  catch(error){if(error instanceof MediaInputError)throw new HttpError(422,error.message);throw error;}
 });
}
