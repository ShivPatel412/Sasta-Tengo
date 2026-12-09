import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {handle,query,assertWritable,body} from '../../../../lib/db.mjs';
import {masterNotifications,markNotificationsRead} from '../../../../lib/master-notifications.mjs';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
export async function GET(request){return handle(async()=>{const owner=await admin();await rateLimit(request,'master-notifications',String(owner.id));return Response.json(await masterNotifications(owner.id,query),{headers});});}
export async function POST(request){return handle(async()=>{const owner=await admin();sameOrigin(request);assertWritable();await rateLimit(request,'master-notification-read',String(owner.id));return Response.json(await markNotificationsRead(owner.id,await body(request,12000)),{headers});});}
