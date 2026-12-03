import {admin} from '../../../../../../lib/auth.mjs';
import {handle} from '../../../../../../lib/db.mjs';
import {controlSnapshot} from '../../../../../../lib/control-room.mjs';
import {gamingSubmissions} from '../../../../../../lib/gaming-intake.mjs';
import {calibrationMedia} from '../../../../../../lib/gaming-calibration.mjs';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=300;
async function serve(request,context,head){return handle(async()=>{const owner=await admin();const params=await context.params;const [submissions,snapshot]=await Promise.all([gamingSubmissions(owner.id),controlSnapshot()]);return calibrationMedia({dataset:params.dataset,asset:params.asset,range:request.headers.get('range'),head,submissions,snapshot});});}
export const GET=(request,context)=>serve(request,context,false);
export const HEAD=(request,context)=>serve(request,context,true);
