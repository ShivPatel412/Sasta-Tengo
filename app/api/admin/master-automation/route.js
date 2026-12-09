import {admin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,query} from '../../../../lib/db.mjs';
import {masterAutomationOverview} from '../../../../lib/master-automation-overview.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 const owner=await admin();await rateLimit(request,'master-automation',String(owner.id));
 return Response.json(await masterAutomationOverview(new URL(request.url).searchParams,query),{headers:{'Cache-Control':'private, no-store'}});
});}
