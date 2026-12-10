import {gamingIntakeEnabled} from '../../../../lib/gaming-access.mjs';
import { query, insert, transaction, assertWritable, handle, body, HttpError, validRecordId, pageNumber } from '../../../../lib/db.mjs';
import { admin, sameOrigin, rateLimit, signIn, signOut, listSessions, revokeSession, currentSessionToken } from '../../../../lib/auth.mjs';
import { loginSchema, contactUpdate, appointmentUpdate, projectSchema, experienceSchema, typeSchema, storageData, serialize } from '../../../../lib/validation.mjs';
import {loadAppearance,saveAppearance} from '../../../../lib/dashboard-preferences.mjs';
import {dashboardStats} from '../../../../lib/dashboard-stats.mjs';
import {lockBooking,bookingConflict} from '../../../../lib/booking.mjs';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const tables = { contacts: 'contacts', appointments: 'appointments', projects: 'projects', experiences: 'experience', types: 'project_types' };
const schemas = { contacts: contactUpdate, appointments: appointmentUpdate, projects: projectSchema, experiences: experienceSchema, types: typeSchema };
const json = data => Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
async function route(request, context) {
  return handle(async () => {
    const { path } = await context.params;
    const [resource, id] = path;
    if (request.method !== 'GET') sameOrigin(request);
    if (resource === 'login' && path.length === 1 && request.method === 'POST') {
      await rateLimit(request, 'login');
      const input = loginSchema.parse(await body(request, 4000));
      await rateLimit(request, 'login', input.email.toLowerCase());
      await signIn(input.email, input.password); return json({ ok: true });
    }
    const owner = await admin();
    if(resource==='sessions'){
      if(request.method==='GET'&&path.length===1)return json({data:await listSessions(owner.id,await currentSessionToken())});
      if(request.method==='DELETE'&&path.length===2){await revokeSession(owner.id,id,await currentSessionToken());return json({ok:true});}
      throw new HttpError(405,'Method not allowed.');
    }
    if(resource==='appearance'&&path.length===1){
      if(request.method==='GET')return json(await loadAppearance(owner.id,query));
      if(request.method==='PUT'){assertWritable();return json(await saveAppearance(owner.id,await body(request,2000),query));}
      throw new HttpError(405,'Method not allowed.');
    }
    if (resource === 'logout' && path.length === 1 && request.method === 'POST') { await signOut(); return json({ ok: true }); }
    if (resource === 'session' && path.length === 1 && request.method === 'GET') return json({ readOnly: process.env.MIGRATION_READ_ONLY !== '0', gamingIntakeEnabled:gamingIntakeEnabled(), uploadsEnabled: Boolean(process.env.MEDIA_STORAGE_ROOT), user: { name:owner.name,email:owner.email },appearance:await loadAppearance(owner.id,query) });
    if (resource === 'categories' && path.length === 1 && request.method === 'GET') {
      return json(await query('SELECT category,name FROM project_types UNION SELECT category,category AS name FROM projects WHERE category NOT IN (SELECT category FROM project_types WHERE category IS NOT NULL) ORDER BY name'));
    }
    if (resource === 'stats' && path.length === 1 && request.method === 'GET') return json(await dashboardStats(query));
    const table = Object.hasOwn(tables,resource)?tables[resource]:null;
    if (!table || path.length > 2 || (id && !validRecordId(id))) throw new HttpError(404, 'Not found.');
    if (request.method === 'GET') {
      const url = new URL(request.url);
      const page = pageNumber(url.searchParams.get('page'));
      const clauses = [], values = [];
      if (id) { clauses.push('id=?'); values.push(id); }
      const search = url.searchParams.get('search')?.slice(0,255);
      const columns = { contacts: ['name','email','phone','subject'], appointments: ['client_name','client_email','client_phone'], projects: ['title'], experiences: ['title','company'], types: ['name'] }[resource];
      if (search) { clauses.push('(' + columns.map(column => `\`${column}\` LIKE ?`).join(' OR ') + ')'); values.push(...columns.map(() => `%${search}%`)); }
      const filter = url.searchParams.get('filter');
      if(resource==='contacts'&&['new','contacted','qualified','closed'].includes(filter)){clauses.push('lead_status=?');values.push(filter);}
      if (resource === 'contacts' && filter === 'unread') clauses.push('is_read=0');
      if (resource === 'contacts' && filter === 'read') clauses.push('is_read=1');
      if (resource === 'appointments' && ['pending','confirmed','completed','cancelled'].includes(filter)) { clauses.push('status=?'); values.push(filter); }
      if (resource === 'appointments' && url.searchParams.get('kind') === 'requests') clauses.push('request_data IS NOT NULL');
      if (resource === 'appointments' && url.searchParams.get('kind') === 'bookings') clauses.push('request_data IS NULL');
      const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
      const selection = resource === 'appointments' ? 'appointments.*,(SELECT title FROM services WHERE services.id=appointments.service_id) AS service_title' : '*';
      const [rows,totals] = await Promise.all([
        query(`SELECT ${selection} FROM \`${table}\`${where} ORDER BY id DESC LIMIT 20 OFFSET ${Math.floor((page-1)*20)}`, values),
        id?Promise.resolve(null):query(`SELECT COUNT(*) AS count FROM \`${table}\`${where}`, values)
      ]);
      if (id && !rows.length) throw new HttpError(404, 'Not found.');
      const count=id?rows.length:totals[0].count;
      return json({ data: rows.map(row => serialize(row, table)), count, page });
    }
    assertWritable();
    const existing = id ? (await query(`SELECT * FROM \`${table}\` WHERE id=?`, [id]))[0] : null;
    if (id && !existing) throw new HttpError(404, 'Not found.');
    if (request.method === 'DELETE') {
      if (!id || resource === 'appointments') throw new HttpError(405, 'Method not allowed.');
      if (resource === 'types') {
        await transaction(async connection => {
          const [category] = await query('SELECT category FROM project_types WHERE id=? FOR UPDATE', [id], connection);
          if (!category) throw new HttpError(404, 'Not found.');
          if ((await query('SELECT id FROM projects WHERE category=? LIMIT 1', [category.category], connection)).length) throw new HttpError(409, 'Move projects to another type first.');
          await query('DELETE FROM project_types WHERE id=?', [id], connection);
        });
      } else if(['contacts','appointments'].includes(resource)&&process.env.NEXT_PUBLIC_LEADS_ENABLED==='1'){
        await transaction(async connection=>{
          await query('DELETE FROM next_lead_conversations WHERE resource=? AND record_id=?',[resource,id],connection);
          await query(`DELETE FROM \`${table}\` WHERE id=?`,[id],connection);
        });
      } else await query(`DELETE FROM \`${table}\` WHERE id=?`, [id]);
      // Media is retained for recovery; remove orphaned blobs only after a backup review.
      return json({ ok: true });
    }
    if (!['POST','PUT'].includes(request.method) || (request.method === 'POST' && id) || (request.method === 'PUT' && !id)) throw new HttpError(405, 'Method not allowed.');
    if (['contacts','appointments'].includes(resource) && !id) throw new HttpError(405, 'Create leads through the public form.');
    let data = schemas[resource].parse(await body(request));
    if (resource === 'types') data.category = data.name;
    if (resource === 'experiences' && data.is_current) data.end_date = null;
    const save = async connection => {
      if (resource === 'appointments' && existing.appointment_date) {
        await lockBooking(connection);
        if (['pending','confirmed'].includes(data.status) && await bookingConflict(existing.appointment_date, connection, id)) {
          throw new HttpError(409, 'This time slot is no longer available.');
        }
      }
      if (resource === 'types' && id) {
        const [category] = await query('SELECT category FROM project_types WHERE id=? FOR UPDATE', [id], connection);
        if (!category) throw new HttpError(404, 'Not found.');
        await query('UPDATE project_types SET name=?,category=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
          [data.name,data.category,id], connection);
        if (category.category !== data.category) {
          await query('UPDATE projects SET category=? WHERE category=?', [data.category,category.category], connection);
        }
        return;
      }
      if (resource === 'projects') {
        const categories = await query('SELECT id FROM project_types WHERE category=? FOR UPDATE', [data.category], connection);
        const legacy = await query('SELECT id FROM projects WHERE category=? LIMIT 1', [data.category], connection);
        if (!categories.length && !legacy.length) throw new HttpError(422, 'Create the project type first.');
      }
      data = storageData(data);
      if (id) await query(`UPDATE \`${table}\` SET ${Object.keys(data).map(k => `\`${k}\`=?`).join(',')},updated_at=UTC_TIMESTAMP() WHERE id=?`, [...Object.values(data),id], connection);
      else await insert(table, data, connection);
    };
    try { await transaction(save); }
    catch (error) {
      if (resource === 'types' && error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A category with this name already exists.');
      throw error;
    }
    return json({ ok: true });
  });
}
export { route as GET, route as POST, route as PUT, route as DELETE };
