import {admin} from '../../../../../lib/auth.mjs';
import {handle,HttpError,query} from '../../../../../lib/db.mjs';
import {mediaDetails} from '../../../../../lib/media-details.mjs';
import {MediaInputError} from '../../../../../lib/local-media-storage.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request,context){
 return handle(async()=>{
  await admin();
  if(!process.env.MEDIA_STORAGE_ROOT)throw new HttpError(503,'Media storage is not configured.');
  const {file}=await context.params;
  try{return Response.json(await mediaDetails(process.env.MEDIA_STORAGE_ROOT,file,query),{headers:{'Cache-Control':'private, no-store'}});}
  catch(error){if(error instanceof MediaInputError||error.code==='ENOENT')throw new HttpError(404,'Media not found.');throw error;}
 });
}
