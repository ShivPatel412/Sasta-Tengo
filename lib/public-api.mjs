import {submitPublicForm} from './public-form-service.mjs';
import {publicReadStatement} from './public-read-sql.mjs';
import {sqlDialect} from './auth-sql.mjs';
import { query, assertWritable, handle, body, HttpError, validRecordId } from './db.mjs';
import { rateLimit } from './rate-limit.mjs';
import {authenticatePublicProxy}
  from './public-proxy-auth.mjs';

import { serialize } from './validation.mjs';
import { deliver } from './mail.mjs';
import { isLocalPreview } from './preview.mjs';
const tables = { services: 'services', projects: 'projects', experience: 'experience', education: 'education' };
function dispatchMail(schedule) {
  schedule(async () => {
    try { await deliver(); }
    catch { console.error('Notification dispatch failed; enquiry remains in the mail outbox.'); }
  });
}
export async function GET(request, context) {
  return handle(async () => {
    const { path } = await context.params;
    const [resource, action, category] = path; const table = Object.hasOwn(tables,resource)?tables[resource]:null;
    if (!table) throw new HttpError(404, 'Not found.');
    let filter = 'all'; let values = [];
    if (path.length === 1) filter = 'all';
    else if (resource === 'projects' && action === 'featured' && path.length === 2) filter = 'featured';
    else if (resource === 'projects' && action === 'category' && path.length === 3) { filter = 'category'; values = [category]; }
    else if (validRecordId(action) && path.length === 2) { filter = 'id'; values = [action]; }
    else throw new HttpError(404, 'Not found.');
    const single = path.length === 2 && validRecordId(action);
    if (isLocalPreview()) {
      if (single) throw new HttpError(404, 'No saved records are loaded in local preview.');
      return Response.json([], { headers: { 'Cache-Control': 'no-store', 'X-Local-Preview': '1' } });
    }
    if (sqlDialect()==='postgres' && single && BigInt(action)>9223372036854775807n) throw new HttpError(404, 'Not found.');
    const rows = (await query(publicReadStatement(resource,filter), values)).map(row => serialize(row, table));
    if (single && !rows[0]) throw new HttpError(404, 'Not found.');
    return Response.json(single ? rows[0] : rows, { headers: { 'Cache-Control': 'no-store' } });
  });
}
export async function POST(request, context, schedule) {
  return handle(async () => {
    const { path } = await context.params;
    if (path.length !== 1 || !['contacts','appointments','project-requests'].includes(path[0])) throw new HttpError(404, 'Not found.');
    assertWritable();
    // Queue writers and dispatchers must be converted before enabling PostgreSQL submissions.
    if(sqlDialect()==='postgres')throw new HttpError(503,'Public submissions are temporarily unavailable in PostgreSQL staging.');

    const verifiedIp =
      await authenticatePublicProxy(request);

    await rateLimit(
      request,
      'leads',
      verifiedIp || ''
    );
    const input = await body(request);
    const result=await submitPublicForm(path[0],input);
    dispatchMail(schedule);
    return Response.json(result,{status:201});
  });
}
