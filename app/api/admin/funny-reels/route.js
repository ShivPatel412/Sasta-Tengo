import {gamingIntakeEnabled} from '../../../../lib/gaming-access.mjs';
import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {assertWritable,body,handle} from '../../../../lib/db.mjs';
import {controlSnapshot} from '../../../../lib/control-room.mjs';
import {gamingWorkspace} from '../../../../lib/gaming-v71.mjs';
import {gamingSubmissions,submitGamingVideo} from '../../../../lib/gaming-intake.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers={'Cache-Control':'private, no-store'};

export async function GET() {
  return handle(async () => {
    const owner=await admin();
    const [snapshot,submissions]=await Promise.all([controlSnapshot().catch(()=>null),gamingSubmissions(owner.id)]);
    return Response.json(gamingWorkspace(snapshot,submissions),{headers});
  });
}

export async function POST(request) {
  return handle(async () => {
    const owner=await admin();
    sameOrigin(request);
    if(!gamingIntakeEnabled())assertWritable();
    await rateLimit(request,'gaming-intake',String(owner.id));
    const result=await submitGamingVideo(owner.id,await body(request,4096));
    return Response.json(result,{status:result.duplicate?200:202,headers});
  });
}
