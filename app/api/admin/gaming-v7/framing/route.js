import {admin,sameOrigin,rateLimit} from '../../../../../lib/auth.mjs';
import {assertWritable,body,handle} from '../../../../../lib/db.mjs';
import {listFraming,recordDecision} from '../../../../../lib/v7-framing.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){
 return handle(async()=>{
  await admin();
  const url=new URL(request.url);
  return Response.json(await listFraming({source:url.searchParams.get('source_sha256'),after:url.searchParams.get('after')||'',limit:url.searchParams.get('limit')||12}),{headers:{'Cache-Control':'private, no-store'}});
 });
}
export async function POST(request){
 return handle(async()=>{
  const reviewer=await admin();sameOrigin(request);assertWritable();
  const input=await body(request,16000);
  await rateLimit(request,'v7-framing-review',String(reviewer.id)+':'+String(input.candidate_id).slice(0,160));
  return Response.json(await recordDecision(reviewer,input),{headers:{'Cache-Control':'private, no-store'}});
 });
}

