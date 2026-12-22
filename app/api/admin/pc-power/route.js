import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {assertWritable,body,handle} from '../../../../lib/db.mjs';
import {getPCPowerStatus,requestPCPower} from '../../../../lib/pc-power.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=value=>Response.json(value,{headers:{'Cache-Control':'private, no-store'}});
export async function GET(request){return handle(async()=>{
  const owner=await admin();
  await rateLimit(request,'md16-server-read',String(owner.id));
  return json(await getPCPowerStatus(owner.id,new URL(request.url).searchParams.get('request_id')));
});}
export async function POST(request){return handle(async()=>{
  sameOrigin(request);assertWritable();const owner=await admin();
  await rateLimit(request,'pc-power-write',String(owner.id));
  return json(await requestPCPower(owner.id,await body(request,1024)));
});}
