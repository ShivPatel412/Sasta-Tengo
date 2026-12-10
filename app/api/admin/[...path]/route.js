import {gamingIntakeEnabled} from '../../../../lib/gaming-access.mjs';
import { query, insert, transaction, assertWritable, handle, body, HttpError, validRecordId, pageNumber } from '../../../../lib/db.mjs';
import { dialectSql, isDuplicateError, isPg, whereBuilder } from '../../../../lib/dialect-sql.mjs';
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
    const pg = isPg();
    const q = pg ? '"' : '`';
    const table = Object.hasOwn(tables,resource)?tables[resource]:null;
    if (!table || path.length > 2 || (id && !validRecordId(id))) throw new HttpError(404, 'Not found.');
    if (request.method === 'GET') {
      const url = new URL(request.url);
      const page = pageNumber(url.searchParams.get('page'));
      const w = whereBuilder(pg);
      if (id) w.add('id=?', p => `id=${p}`, id);
      const search = url.searchParams.get('search')?.slice(0,255);
      const columns = { contacts: ['name','email','phone','subject'], appointments: ['client_name','client_email','client_phone'], projects: ['title'], experiences: ['title','company'], types: ['name'] }[resource];
      if (search) {
        w.add(
          '(' + columns.map(column => `\`${column}\` LIKE ?`).join(' OR ') + ')',
          (...ps) => '(' + columns.map((column, i) => `COALESCE(${q}${column}${q}::text,'') ILIKE ${ps[i]}`).join(' OR ') + ')',
          ...columns.map(() => `%${search}%`)
        );
      }
      const filter = url.searchParams.get('filter');
      if(resource==='contacts'&&['new','contacted','qualified','closed'].includes(filter)) w.add('lead_status=?', p => `lead_status=${p}`, filter);
      if (resource === 'contacts' && filter === 'unread') w.addRaw('is_read=0', 'is_read IS FALSE');
      if (resource === 'contacts' && filter === 'read') w.addRaw('is_read=1', 'is_read IS TRUE');
      if (resource === 'appointments' && ['pending','confirmed','completed','cancelled'].includes(filter)) w.add('status=?', p => `status=${p}`, filter);
      if (resource === 'appointments' && url.searchParams.get('kind') === 'requests') w.addRaw('request_data IS NOT NULL');
      if (resource === 'appointments' && url.searchParams.get('kind') === 'bookings') w.addRaw('request_data IS NULL');
      const where = w.clauses.length ? ' WHERE ' + w.clauses.join(' AND ') : '';
      const selection = resource === 'appointments' ? 'appointments.*,(SELECT title FROM services WHERE services.id=appointments.service_id) AS service_title' : '*';
      const [rows,totals] = await Promise.all([
        query(`SELECT ${selection} FROM ${q}${table}${q}${where} ORDER BY id DESC LIMIT 20 OFFSET ${Math.floor((page-1)*20)}`, w.values),
        id?Promise.resolve(null):query(`SELECT COUNT(*) AS count FROM ${q}${table}${q}${where}`, w.values)
      ]);
      if (id && !rows.length) throw new HttpError(404, 'Not found.');
      const count=id?rows.length:Number(totals[0].count);
      return json({ data: rows.map(row => serialize(row, table)), count, page });
    }
    assertWritable();
    const existing = id ? (await query(dialectSql(`SELECT * FROM \`${table}\` WHERE id=?`, `SELECT * FROM "${table}" WHERE id=$1`), [id]))[0] : null;
    if (id && !existing) throw new HttpError(404, 'Not found.');
    if (request.method === 'DELETE') {
      if (!id || resource === 'appointments') throw new HttpError(405, 'Method not allowed.');
      if (resource === 'types') {
        await transaction(async connection => {
          const [category] = await query(dialectSql('SELECT category FROM project_types WHERE id=? FOR UPDATE', 'SELECT category FROM project_types WHERE id=$1 FOR UPDATE'), [id], connection);
          if (!category) throw new HttpError(404, 'Not found.');
          if ((await query(dialectSql('SELECT id FROM projects WHERE category=? LIMIT 1', 'SELECT id FROM projects WHERE category=$1 LIMIT 1'), [category.category], connection)).length) throw new HttpError(409, 'Move projects to another type first.');
          await query(dialectSql('DELETE FROM project_types WHERE id=?', 'DELETE FROM project_types WHERE id=$1'), [id], connection);
        });
      } else if(['contacts','appointments'].includes(resource)&&process.env.NEXT_PUBLIC_LEADS_ENABLED==='1'){
        await transaction(async connection=>{
          await query(dialectSql('DELETE FROM next_lead_conversations WHERE resource=? AND record_id=?', 'DELETE FROM next_lead_conversations WHERE resource=$1 AND record_id=$2'),[resource,id],connection);
          await query(dialectSql(`DELETE FROM \`${table}\` WHERE id=?`, `DELETE FROM "${table}" WHERE id=$1`),[id],connection);
        });
      } else await query(dialectSql(`DELETE FROM \`${table}\` WHERE id=?`, `DELETE FROM "${table}" WHERE id=$1`), [id]);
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
        const [category] = await query(dialectSql('SELECT category FROM project_types WHERE id=? FOR UPDATE', 'SELECT category FROM project_types WHERE id=$1 FOR UPDATE'), [id], connection);
        if (!category) throw new HttpError(404, 'Not found.');
        await query(dialectSql('UPDATE project_types SET name=?,category=?,updated_at=UTC_TIMESTAMP() WHERE id=?', 'UPDATE project_types SET name=$1,category=$2,updated_at=CURRENT_TIMESTAMP WHERE id=$3'),
          [data.name,data.category,id], connection);
        if (category.category !== data.category) {
          await query(dialectSql('UPDATE projects SET category=? WHERE category=?', 'UPDATE projects SET category=$1 WHERE category=$2'), [data.category,category.category], connection);
        }
        return;
      }
      if (resource === 'projects') {
        const categories = await query(dialectSql('SELECT id FROM project_types WHERE category=? FOR UPDATE', 'SELECT id FROM project_types WHERE category=$1 FOR UPDATE'), [data.category], connection);
        const legacy = await query(dialectSql('SELECT id FROM projects WHERE category=? LIMIT 1', 'SELECT id FROM projects WHERE category=$1 LIMIT 1'), [data.category], connection);
        if (!categories.length && !legacy.length) throw new HttpError(422, 'Create the project type first.');
      }
      data = storageData(data);
      const keys = Object.keys(data);
      if (id) {
        const updateSql = pg
          ? `UPDATE "${table}" SET ${keys.map((k,i) => `"${k}"=$${i+1}`).join(',')},updated_at=CURRENT_TIMESTAMP WHERE id=$${keys.length+1}`
          : `UPDATE \`${table}\` SET ${keys.map(k => `\`${k}\`=?`).join(',')},updated_at=UTC_TIMESTAMP() WHERE id=?`;
        await query(updateSql, [...Object.values(data),id], connection);
      } else await insert(table, data, connection);
    };
    try { await transaction(save); }
    catch (error) {
      if (resource === 'types' && isDuplicateError(error)) throw new HttpError(409, 'A category with this name already exists.');
      throw error;
    }
    return json({ ok: true });
  });
}
export { route as GET, route as POST, route as PUT, route as DELETE };
