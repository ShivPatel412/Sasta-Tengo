import {z} from 'zod';
import {HttpError,insert,query,transaction} from './db.mjs';
import {validId} from './workspace-tasks.mjs';

const profile=z.object({
  name:z.string().trim().min(1).max(255),
  email:z.string().trim().pipe(z.email().max(255)),
  phone:z.string().trim().max(20).refine(value=>!value||(/^[+0-9 ().-]+$/.test(value)&&value.replace(/\D/g,'').length>=7),'Enter a valid phone number.').transform(value=>value||null),
  confirmDuplicate:z.boolean().default(false)
}).strict();
const digits=value=>String(value??'').replace(/\D/g,'');
export async function saveContactProfile(id,input,atomic=transaction){
  if(id&&!validId(id))throw new HttpError(404,'Contact not found.');
  const {confirmDuplicate,...identity}=profile.parse(input);
  return atomic(async connection=>{
    // The public contact writer uses this same row to serialize contact insertion.
    await query('INSERT INTO next_booking_mutex (id) VALUES (2) ON DUPLICATE KEY UPDATE id=2',[],connection);
    if(id&&!(await query('SELECT id FROM contacts WHERE id=? FOR UPDATE',[id],connection)).length)throw new HttpError(404,'Contact not found.');
    if(!confirmDuplicate){
      const phone=digits(identity.phone);
      const matches=await query("SELECT id FROM contacts WHERE id<>? AND (email=? OR (?<>'' AND REGEXP_REPLACE(phone,'[^0-9]','')=?)) LIMIT 1",[id||'0',identity.email,phone,phone],connection);
      if(matches.length)throw new HttpError(409,'The email or phone matches an existing contact. Review the match or confirm a separate record.');
    }
    if(id){
      await query('UPDATE contacts SET name=?,email=?,phone=?,updated_at=UTC_TIMESTAMP() WHERE id=?',[identity.name,identity.email,identity.phone,id],connection);
      return {id};
    }
    return {id:await insert('contacts',{...identity,subject:'',message:'',is_read:1,is_manual:1},connection)};
  });
}
export async function contactActivity(id,run=query){
  if(!validId(id))throw new HttpError(404,'Contact not found.');
  const [contact]=await run('SELECT id,is_manual,email,phone,created_at,updated_at FROM contacts WHERE id=?',[id]);
  if(!contact)throw new HttpError(404,'Contact not found.');
  const phone=digits(contact.phone),params=[contact.email,phone,phone];
  const submissions=await run("SELECT id,subject,created_at FROM contacts WHERE id<>? AND is_manual=0 AND (email=? OR (?<>'' AND REGEXP_REPLACE(phone,'[^0-9]','')=?)) ORDER BY created_at DESC,id DESC LIMIT 10",[id,...params]);
  const appointments=await run("SELECT id,status,appointment_date,created_at,request_data IS NOT NULL AS project_request FROM appointments WHERE client_email=? OR (?<>'' AND REGEXP_REPLACE(client_phone,'[^0-9]','')=?) ORDER BY created_at DESC,id DESC LIMIT 10",params);
  return {createdAt:contact.created_at,updatedAt:contact.updated_at,originalSubmission:!contact.is_manual,submissions,appointments};
}
