import {admin,sameOrigin,rateLimit} from '../../../../../lib/auth.mjs';
import {assertWritable,body,handle} from '../../../../../lib/db.mjs';
import {saveV7Intake,v7Requests} from '../../../../../lib/v7-intake.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
  return handle(async()=>{
    const owner=await admin();
    return Response.json({requests:await v7Requests(owner.id)},{headers:{'Cache-Control':'private, no-store'}});
  });
}
export async function POST(request){
  return handle(async()=>{
    const owner=await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request,'v7-intake',String(owner.id));
    const result=await saveV7Intake(owner.id,await body(request,4096));
    return Response.json(result,{status:result.duplicate?200:202,headers:{'Cache-Control':'private, no-store'}});
  });
}
