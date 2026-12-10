import {admin,sameOrigin,rateLimit} from '../../../../lib/auth.mjs';
import {assertWritable,body,handle,HttpError} from '../../../../lib/db.mjs';
import {loadNotificationPolicy,saveNotificationPolicy,notificationHistory,approveNotificationRetry,emailTemplate} from '../../../../lib/notification-settings.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){return handle(async()=>{
 await admin();const search=new URL(request.url).searchParams;
 return Response.json(search.get('view')==='preferences'?{policy:await loadNotificationPolicy()}:await notificationHistory(search),{headers:{'Cache-Control':'private, no-store'}});
});}
export async function POST(request){return handle(async()=>{
 const owner=await admin();sameOrigin(request);await rateLimit(request,'notifications',String(owner.id));
 const input=await body(request,4096);
 if(input.action==='preview')return Response.json({...emailTemplate('contact',{id:'synthetic-preview'}),sent:false,dry_run:true});
 assertWritable();
 if(input.action==='preferences')return Response.json({policy:await saveNotificationPolicy(input.policy)});
 if(input.action==='retry')return Response.json(await approveNotificationRetry({id:input.id,delivery_reviewed:input.delivery_reviewed}));
 throw new HttpError(422,'Unsupported notification action.');
});}
