import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {assertWritable,body,handle} from '../../../../lib/db.mjs';
import {controlSnapshot} from '../../../../lib/control-room.mjs';
import {gamingV7} from '../../../../lib/gaming-v7.mjs';
import {gamingSnapshot} from '../../../../lib/gaming-studio.mjs';
import {gamingSubmissions,submitGamingVideo} from '../../../../lib/gaming-intake.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const owner=await admin();
    const [snapshot,submissions]=await Promise.all([controlSnapshot().catch(()=>null),gamingSubmissions(owner.id)]);
    return Response.json({...gamingSnapshot(snapshot),submissions,v7:gamingV7(snapshot?.automations?.gaming_v7)}, {headers:{'Cache-Control':'private, no-store'}});
  });
}

export async function POST(request) {
  return handle(async () => {
    const owner=await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request,'gaming-intake',String(owner.id));
    const result=await submitGamingVideo(owner.id,await body(request,4096));
    return Response.json(result,{status:result.state==='QUEUED'?202:200,headers:{'Cache-Control':'private, no-store'}});
  });
}
