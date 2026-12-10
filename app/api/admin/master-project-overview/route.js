import {admin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,query} from '../../../../lib/db.mjs';
import {masterProjectOverview} from '../../../../lib/master-project-overview.mjs';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{const owner=await admin();await rateLimit(request,'master-project-overview',String(owner.id));return Response.json(await masterProjectOverview(query),{headers:{'Cache-Control':'private, no-store'}});});}
