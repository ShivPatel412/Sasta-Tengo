import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,assertWritable,query} from '../../../../lib/db.mjs';
import {backendHealth,captureHealth} from '../../../../lib/backend-monitoring.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 await admin();
 if(new URL(request.url).searchParams.get('view')==='history'){
  const rows=await query('SELECT id,correlation_id,status,payload,created_at FROM next_backend_health_history ORDER BY created_at DESC,id DESC LIMIT 50');
  return Response.json({data:rows},{headers:{'Cache-Control':'private, no-store'}});
 }
 const health=await backendHealth();
 return Response.json(health,{status:health.status==='unhealthy'?503:200,headers:{'Cache-Control':'private, no-store'}});
});}
export async function POST(request){return handle(async()=>{
 const owner=await admin();sameOrigin(request);assertWritable();await rateLimit(request,'health-capture',String(owner.id));
 return Response.json(await captureHealth(),{headers:{'Cache-Control':'private, no-store'}});
});}
