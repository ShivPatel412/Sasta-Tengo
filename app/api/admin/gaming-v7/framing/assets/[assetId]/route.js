import {admin} from '../../../../../../../lib/auth.mjs';
import {handle} from '../../../../../../../lib/db.mjs';
import {previewAsset} from '../../../../../../../lib/v7-framing.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request,{params}){
 return handle(async()=>{
  await admin();
  const {assetId}=await params;
  const asset=await previewAsset(assetId);
  return new Response(asset.bytes,{headers:{'Content-Type':asset.mime,'Content-Length':String(asset.bytes.length),
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 });
}

