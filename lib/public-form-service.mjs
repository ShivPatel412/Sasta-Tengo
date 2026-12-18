import {publicWriteStatement} from './public-write-sql.mjs';
import {sqlDialect} from './auth-sql.mjs';
import {query,transaction,insert,HttpError} from './db.mjs';
import {contactSchema,appointmentSchema,requestSchema,storageData} from './validation.mjs';
import {enqueue} from './mail.mjs';
import {enqueueLead,requireLeadIntegration} from './lead-conversations.mjs';
import {lockBooking,bookingConflict} from './booking.mjs';

// Internal transactional service. HTTP authentication, rate limits and write gates remain in the route.
export async function submitPublicForm(resource,input){
 if(!['contacts','appointments','project-requests'].includes(resource))throw new HttpError(404,'Not found.');
 if(sqlDialect()==='postgres'){
 const staging=process.env.PG_MIGRATION_STAGING==='1'&&process.env.PG_PRODUCTION_APPROVED!=='1'&&process.env.PGAPP_SCHEMA==='sasta_pg05_val'&&process.env.PG_PUBLIC_FORM_TEST_ONLY==='1';
 const production=process.env.PG_PRODUCTION_APPROVED==='1'&&process.env.PG_MIGRATION_STAGING!=='1'&&process.env.PGAPP_SCHEMA==='sasta'&&process.env.PGDATABASE==='sasta_tengo'&&process.env.PGUSER==='sasta_pg_runtime'&&process.env.MIGRATION_READ_ONLY==='0';
 if(!staging&&!production)throw new HttpError(503,'PostgreSQL form submissions are not approved.');
 }
    if(input.whatsapp_consent===true)requireLeadIntegration();
    if (resource === 'contacts') {
      const data = contactSchema.parse(input);
      await transaction(async connection => {
        // Serialize the duplicate check and insert on a dedicated contact mutex row.
        await query(publicWriteStatement('contactLock'), [], connection);
        const duplicate = await query(publicWriteStatement('contactDuplicate'), [data.email,data.subject,data.message], connection);
        if (duplicate.length) return;
        const {whatsapp_consent,...answers}=data;
        const id = await insert('contacts', storageData({ ...answers, is_read: false }), connection);
        await enqueue('contact', id, connection);
        await enqueueLead('contacts',id,data,connection);
      });
      return {message:'Your message has been received.'};
    }
    if (resource === 'project-requests') {
      const data = requestSchema.parse(input);
      await transaction(async connection => {
        const id = await insert('appointments', storageData({ client_name: data.fullName, client_email: data.email, client_phone: data.phone, notes: data.description, request_data: JSON.stringify(data) }), connection);
        await enqueue('request', id, connection);
        await enqueueLead('appointments',id,data,connection);
      });
    } else {
      const data = appointmentSchema.parse(input);
      await transaction(async connection => {
        // The old site treats each time slot as global, even across services.
        await lockBooking(connection);
        const service = await query(publicWriteStatement('activeService'), [data.service_id], connection);
        if (!service.length) throw new HttpError(422, 'Choose an available service.');
        const iso = new Date(data.appointment_date).toISOString();
        const instant = sqlDialect()==='postgres' ? iso.slice(0,19)+'Z' : iso.slice(0,19).replace('T',' ');
        if (await bookingConflict(instant, connection)) throw new HttpError(422, 'This time slot is no longer available.');
        const {whatsapp_consent,...answers}=data;
        const id=await insert('appointments', storageData({ ...answers, appointment_date: instant }), connection);
        await enqueue('request',id,connection);
        await enqueueLead('appointments',id,data,connection);
      });
    }
 return {message:'Your request has been received.'};
}
