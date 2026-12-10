import {admin} from '../../../../../../lib/auth.mjs';
import {handle,HttpError,assertWritable} from '../../../../../../lib/db.mjs';
import {createPortfolioThumbnail} from '../../../../../../lib/media-thumbnails.mjs';
import {readStoredImage,MediaInputError} from '../../../../../../lib/local-media-storage.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request,context){
 return handle(async()=>{
  await admin(); assertWritable();
  if(!process.env.MEDIA_STORAGE_ROOT)throw new HttpError(503,'Media storage is not configured.');
  const {file}=await context.params;
  try{
   const thumb=await createPortfolioThumbnail(process.env.MEDIA_STORAGE_ROOT,file);
   const {bytes,contentType}=await readStoredImage(process.env.MEDIA_STORAGE_ROOT,'portfolio-thumbnails',thumb.filename);
   return new Response(bytes,{headers:{'Content-Type':contentType,'Content-Length':String(bytes.length),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }catch(error){
   if(error instanceof MediaInputError||error.code==='ENOENT')throw new HttpError(404,'Media not found.');
   throw error;
  }
 });
}
