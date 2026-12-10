import {admin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,query} from '../../../../lib/db.mjs';
import {searchRecords} from '../../../../lib/master-search.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 const owner=await admin();await rateLimit(request,'master-search',String(owner.id));
 return Response.json({data:await searchRecords(owner.id,new URL(request.url).searchParams.get('q')||'',query)},{headers:{'Cache-Control':'private, no-store'}});
});}
