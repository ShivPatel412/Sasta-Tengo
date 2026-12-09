import {contactActivity,saveContactProfile} from '../../../../../lib/crm-contacts.mjs';
import {admin,sameOrigin,rateLimit} from '../../../../../lib/auth.mjs';
import {assertWritable,body,handle,HttpError} from '../../../../../lib/db.mjs';
import {listLeads,moveLead,crmOverview} from '../../../../../lib/workspace-crm.mjs';
export const runtime='nodejs';
const json=value=>Response.json(value,{headers:{'Cache-Control':'private, no-store'}});
export async function GET(request,context){return handle(async()=>{
  await admin();const {path=[]}=await context.params;
  if(path.length===1&&path[0]==='overview')return json(await crmOverview());
  if(path.length===2&&path[0]==='contacts')return json(await contactActivity(path[1]));
  if(path.length)throw new HttpError(404,'Not found.');
  return json(await listLeads(new URL(request.url)));
});}
export async function PATCH(request,context){return handle(async()=>{
  const owner=await admin();sameOrigin(request);assertWritable();await rateLimit(request,'crm-stage',String(owner.id));
  const {path=[]}=await context.params;
  if(path.length!==2)throw new HttpError(404,'Not found.');
  return json(await moveLead(path[0],path[1],await body(request,1000)));
});}

async function writeContact(request,context){
  return handle(async()=>{
    const owner=await admin();sameOrigin(request);assertWritable();
    const {path=[]}=await context.params;
    if(path[0]!=='contacts'||path.length!==(request.method==='POST'?1:2))throw new HttpError(404,'Not found.');
    await rateLimit(request,'crm-contact-profile',String(owner.id));
    return json(await saveContactProfile(path[1],await body(request,2048)));
  });
}
export {writeContact as POST,writeContact as PUT};
