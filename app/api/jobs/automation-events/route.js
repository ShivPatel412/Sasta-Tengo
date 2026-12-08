import {timingSafeEqual} from 'node:crypto';
import {body,handle,HttpError,assertWritable} from '../../../../lib/db.mjs';
import {recordExecution} from '../../../../lib/automation-executions.mjs';
export const runtime='nodejs';
export async function POST(request){return handle(async()=>{
 const key=process.env.AUTOMATION_CALLBACK_KEY;
 if(!key||key.length<32)throw new HttpError(503,'Execution callbacks are not configured.');
 const supplied=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+key);
 if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))throw new HttpError(401,'Unauthorized.');
 assertWritable();return Response.json(await recordExecution(await body(request,4096)));
});}
