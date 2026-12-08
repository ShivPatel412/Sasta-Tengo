import {admin} from '../../../../lib/auth.mjs';
import {handle,HttpError,pageNumber} from '../../../../lib/db.mjs';
import {listPortfolioMedia,MediaInputError} from '../../../../lib/local-media-storage.mjs';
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
  try{return Response.json(await listPortfolioMedia({search,page,limit}),{headers:{'Cache-Control':'private, no-store'}});}
  catch(error){if(error instanceof MediaInputError)throw new HttpError(422,error.message);throw error;}
 });
}
