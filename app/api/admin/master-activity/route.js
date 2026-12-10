import {admin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,query} from '../../../../lib/db.mjs';
import {masterActivity} from '../../../../lib/master-activity.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 const owner=await admin();await rateLimit(request,'master-activity',String(owner.id));
 return Response.json(await masterActivity(owner.id,query),{headers:{'Cache-Control':'private, no-store'}});
});}
