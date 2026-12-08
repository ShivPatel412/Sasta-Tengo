import {admin} from '../../../../lib/auth.mjs';
import {handle} from '../../../../lib/db.mjs';
import {controlSnapshot} from '../../../../lib/control-room.mjs';
import {gamingSubmissions} from '../../../../lib/gaming-intake.mjs';
import {gamingBackendStatus} from '../../../../lib/gaming-backend-status.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){return handle(async()=>{
 const owner=await admin();
 const [snapshot,submissions]=await Promise.all([controlSnapshot().catch(()=>null),gamingSubmissions(owner.id)]);
 return Response.json(gamingBackendStatus(snapshot,submissions),{headers:{'Cache-Control':'private, no-store'}});
});}
