import {admin} from '../../../../../lib/auth.mjs';
import {handle,HttpError,query} from '../../../../../lib/db.mjs';
import {mediaSummary} from '../../../../../lib/media-details.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 return handle(async()=>{
  await admin();
  if(!process.env.MEDIA_STORAGE_ROOT)throw new HttpError(503,'Media storage is not configured.');
  return Response.json(await mediaSummary(process.env.MEDIA_STORAGE_ROOT,query),{headers:{'Cache-Control':'private, no-store'}});
 });
}
