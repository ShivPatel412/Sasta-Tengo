import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {query,insert,closePostgresDatabase} from '../lib/db.mjs';
import {GET} from '../lib/public-api.mjs';
import {submitPublicForm} from '../lib/public-form-service.mjs';

test('D03-D05 public read and concurrent form staging acceptance',{skip:process.env.PG06B_PUBLIC_LIVE!=='1',timeout:120000},async()=>{
 for(const [key,value] of Object.entries({DB_DIALECT:'postgres',PG_MIGRATION_STAGING:'1',PGAPP_SCHEMA:'sasta_pg05_val',PGDATABASE:'sasta_tengo',PGUSER:'sasta_pg_runtime',MIGRATION_READ_ONLY:'1',PG_PUBLIC_FORM_TEST_ONLY:'1',MAIL_DELIVERY_ENABLED:'0'}))assert.equal(process.env[key],value,key);
 const tag='pg06b-'+randomBytes(12).toString('hex'),email=tag+'@example.invalid';
 const fixtures=[];
 let verified=false;
 const add=async(table,data)=>{const id=await insert(table,data);fixtures.push([table,id]);return id;};
 const read=async(path,status=200)=>{const response=await GET(new Request('http://localhost/api/'+path.join('/')),{params:Promise.resolve({path})});assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'no-store');return response.json();};
 try{
  const [info]=await query("SELECT current_user AS username,current_database() AS db,current_schemas(false)::text AS schemas");
  assert.deepEqual(info,{username:'sasta_pg_runtime',db:'sasta_tengo',schemas:'{pg_catalog,sasta_pg05_val}'});
  verified=true;
  const p=await add('projects',{title:tag,description:'Synthetic',category:tag,is_featured:true,order:2,technologies:JSON.stringify(['React']),gallery:JSON.stringify(['synthetic.jpg']),poster:'synthetic.jpg'});
  const p2=await add('projects',{title:tag+' second',description:'Synthetic',category:tag,is_featured:false,order:1});
  const s=await add('services',{title:tag,description:'Synthetic',is_active:true,price:'12.34',duration:30});
  const s2=await add('services',{title:tag+' second',description:'Synthetic',is_active:true});
  const off=await add('services',{title:tag+' inactive',description:'Synthetic',is_active:false});
  const e=await add('experience',{title:tag,company:'Synthetic',start_date:'2020-01-01',description:'Synthetic',is_current:true,highlights:JSON.stringify(['test'])});
  const ed=await add('education',{degree:tag,institution:'Synthetic',start_year:2020,is_current:false});
  const projects=(await read(['projects'])).filter(x=>[p,p2].includes(String(x.id)));
  assert.deepEqual(projects.map(x=>String(x.id)),[p2,p]);
  const project=await read(['projects',p]);
  assert.equal(project.is_featured,true);assert.deepEqual(project.technologies,['React']);assert.ok(project.poster_url.endsWith('synthetic.jpg'));assert.ok(project.gallery_urls[0].endsWith('synthetic.jpg'));
  assert.ok((await read(['projects','featured'])).some(x=>String(x.id)===p));
  assert.ok(!(await read(['projects','featured'])).some(x=>String(x.id)===p2));
  assert.equal((await read(['projects','category',tag.toUpperCase()])).length,2);
  assert.ok((await read(['services'])).some(x=>String(x.id)===s));
  assert.ok(!(await read(['services'])).some(x=>String(x.id)===off));
  assert.equal((await read(['services',s])).is_active,true);
  await read(['services',off],404);await read(['projects','18446744073709551615'],404);
  await read(['projects','invalid'],404);
  assert.equal((await read(['experience',e])).start_date,'2020-01-01');
  assert.ok((await read(['experience'])).some(x=>String(x.id)===e));
  assert.ok((await read(['education'])).some(x=>String(x.id)===ed));
  assert.equal((await read(['education',ed])).is_current,false);
  console.log('PASS D03: public GET routes, filters, ordering, JSON arrays, media, booleans, dates and error responses');
  const contact={name:tag,email,subject:tag,message:'Synthetic duplicate',whatsapp_consent:false};
  const results=await Promise.allSettled(Array.from({length:8},()=>submitPublicForm('contacts',contact)));
  assert.ok(results.every(x=>x.status==='fulfilled'),JSON.stringify(results.map(x=>x.status==='rejected'?x.reason?.code||x.reason?.name:x.status)));
  let rows=await query('SELECT id FROM contacts WHERE email=$1',[email]);assert.equal(rows.length,1);
  assert.equal((await query("SELECT id FROM next_mail_outbox WHERE kind='contact' AND record_id=$1",[rows[0].id])).length,1);
  assert.equal((await query("SELECT id FROM next_lead_conversations WHERE resource='contacts' AND record_id=$1",[rows[0].id])).length,0);
  await submitPublicForm('contacts',{...contact,message:'Distinct synthetic message'});
  assert.equal((await query('SELECT id FROM contacts WHERE email=$1',[email])).length,2);
  console.log('PASS D04: 8 concurrent duplicate contacts, one queue item, distinct message and no-consent handling');
  const slot=new Date(Date.now()+86400000+randomBytes(3).readUIntBE(0,3)*1000).toISOString().slice(0,19)+'Z';
  const booking={service_id:s,client_name:tag,client_email:email,client_phone:'+12025550123',appointment_date:slot,whatsapp_consent:false};
  await assert.rejects(submitPublicForm('appointments',{...booking,service_id:off}),e=>e.status===422);
  const bookings=await Promise.allSettled(Array.from({length:8},(_,i)=>submitPublicForm('appointments',{...booking,service_id:i%2?s:s2})));
  assert.equal(bookings.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(bookings.filter(x=>x.status==='rejected'&&x.reason?.status===422).length,7);
  rows=await query('SELECT id,appointment_date FROM appointments WHERE client_email=$1',[email]);assert.equal(rows.length,1);
  assert.equal(new Date(rows[0].appointment_date).toISOString(),new Date(slot).toISOString());
  assert.equal((await query("SELECT id FROM next_mail_outbox WHERE kind='request' AND record_id=$1",[rows[0].id])).length,1);
  await query("UPDATE appointments SET status='cancelled' WHERE id=$1",[rows[0].id]);
  await submitPublicForm('appointments',booking);
  assert.equal((await query("SELECT id FROM appointments WHERE client_email=$1 AND status IN ('pending','confirmed')",[email])).length,1);
  console.log('PASS D05: 8 concurrent cross-service bookings, one accepted, seven conflicts, inactive service and cancelled-slot reuse');
 }finally{
  try{
   if(verified){
    for(const [table,field,kind] of [['contacts','email','contact'],['appointments','client_email','request']]){
     const rows=await query('SELECT id FROM '+table+' WHERE '+field+'=$1',[email]);
     for(const {id} of rows){
      await query('DELETE FROM next_mail_delivery_state WHERE outbox_id IN (SELECT id FROM next_mail_outbox WHERE kind=$1 AND record_id=$2)',[kind,id]);
      await query('DELETE FROM next_mail_outbox WHERE kind=$1 AND record_id=$2',[kind,id]);
      await query('DELETE FROM next_mail_dedup WHERE kind=$1 AND record_id=$2',[kind,id]);
      await query('DELETE FROM next_lead_conversations WHERE resource=$1 AND record_id=$2',[table,id]);
      await query('DELETE FROM '+table+' WHERE id=$1 AND '+field+'=$2',[id,email]);
     }
    }
    for(const [table,id] of fixtures.reverse())await query('DELETE FROM '+table+' WHERE id=$1',[id]);
    assert.equal((await query('SELECT id FROM contacts WHERE email=$1',[email])).length,0);
    assert.equal((await query('SELECT id FROM appointments WHERE client_email=$1',[email])).length,0);
    console.log('PASS: synthetic record cleanup (identity sequences and contact mutex may advance)');
   }
  }finally{await closePostgresDatabase();}
 }
});
