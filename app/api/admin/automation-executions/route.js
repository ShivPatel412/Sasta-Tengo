import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,body,assertWritable,HttpError} from '../../../../lib/db.mjs';
import {executionHistory,workflowHealth,retryExecution} from '../../../../lib/automation-executions.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 await admin();const search=new URL(request.url).searchParams;
 return Response.json(search.get('view')==='health'?{data:await workflowHealth()}:await executionHistory(search),{headers:{'Cache-Control':'private, no-store'}});
});}
export async function POST(request){return handle(async()=>{
 const owner=await admin();sameOrigin(request);assertWritable();await rateLimit(request,'automation-retry',String(owner.id));
 const input=await body(request,2048);
 if(input.action!=='retry'||Object.keys(input).some(k=>!['action','id'].includes(k)))throw new HttpError(422,'Choose an execution to review.');
 return Response.json(await retryExecution(input.id));
});}
