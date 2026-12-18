import {admin} from '../../../../lib/auth.mjs';
import {handle} from '../../../../lib/db.mjs';
import {getProjectInventory} from '../../../../lib/project-inventory.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(){
  return handle(async()=>{
    await admin();
    return Response.json(await getProjectInventory(),{headers:{'Cache-Control':'private, no-store'}});
  });
}
