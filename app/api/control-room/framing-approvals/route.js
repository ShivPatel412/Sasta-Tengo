import {handle} from '../../../../lib/db.mjs';
import {feedAuth} from '../../../../lib/control-feed.mjs';
import {approvalExport} from '../../../../lib/v7-framing.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){
 return handle(async()=>{
  feedAuth(request);
  const url=new URL(request.url);
  return Response.json(await approvalExport(url.searchParams.get('source_sha256'),url.searchParams.get('after')||0),{headers:{'Cache-Control':'no-store'}});
 });
}

