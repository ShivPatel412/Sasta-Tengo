import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,body,assertWritable} from '../../../../lib/db.mjs';
import {controlSnapshot} from '../../../../lib/control-room.mjs';
import {gamingSubmissions} from '../../../../lib/gaming-intake.mjs';
import {calibrationView,submitCalibration} from '../../../../lib/gaming-calibration.mjs';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function context(){const owner=await admin();const [submissions,snapshot]=await Promise.all([gamingSubmissions(owner.id),controlSnapshot()]);return {owner,submissions,snapshot};}
export async function GET(){return handle(async()=>{const {submissions,snapshot}=await context();return Response.json({calibration:calibrationView(snapshot,submissions)},{headers:{'Cache-Control':'private, no-store'}});});}
export async function POST(request){return handle(async()=>{const data=await context();sameOrigin(request);assertWritable();await rateLimit(request,'gaming-calibration',String(data.owner.id));return Response.json(await submitCalibration(data.owner.id,await body(request,4096),data),{headers:{'Cache-Control':'private, no-store'}});});}
