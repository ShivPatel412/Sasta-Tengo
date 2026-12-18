import {z} from 'zod';
import {query,transaction,HttpError} from './db.mjs';
import {affectedCount,dialectSql,isPg,whereBuilder} from './dialect-sql.mjs';

const senderSchema=z.string().regex(/^[1-9][0-9]{6,14}$/);
const claimSchema=z.object({action:z.literal('claim'),message_id:z.string().min(8).max(191),sender:senderSchema}).strict();
const leadSchema=z.object({
  action:z.literal('upsert'),sender:senderSchema,
  name:z.string().max(255).optional(),service:z.string().max(255).optional(),
  budget:z.string().max(255).optional(),timeline:z.string().max(255).optional(),
  status:z.enum(['new','contacted','qualified','human_takeover','booking_requested','closed','opted_out']).optional(),
  summary:z.string().max(3000).optional(),booking_request:z.string().max(3000).optional(),
  handoff_requested:z.boolean().optional(),follow_up_at:z.iso.datetime().nullable().optional(),
  message_id:z.string().min(8).max(191)
}).strict();
export const whatsappInput=z.discriminatedUnion('action',[claimSchema,leadSchema]);

export async function ingestWhatsapp(input,{atomic=transaction,run=query}={}){
 const pg=isPg();
 const data=whatsappInput.parse(input);
 if(data.action==='claim'){
  return atomic(async connection=>{
   const result=await run(dialectSql(
    'INSERT IGNORE INTO shiv_whatsapp_message_claims (message_id,sender) VALUES (?,?)',
    'INSERT INTO shiv_whatsapp_message_claims (message_id,sender) VALUES ($1,$2) ON CONFLICT (message_id) DO NOTHING RETURNING message_id'
   ),[data.message_id,data.sender],connection);
   return {accepted:affectedCount(result,pg)>0,message_id:data.message_id};
  });
 }
 const timestamp=data.follow_up_at?new Date(data.follow_up_at).toISOString().slice(0,19).replace('T',' '):null;
 return atomic(async connection=>{
  await run(dialectSql(
   'INSERT IGNORE INTO shiv_whatsapp_leads (sender,created_at,updated_at) VALUES (?,UTC_TIMESTAMP(),UTC_TIMESTAMP())',
   'INSERT INTO shiv_whatsapp_leads (sender,created_at,updated_at) VALUES ($1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT (sender) DO NOTHING'
  ),[data.sender],connection);
  const [row]=await run(dialectSql(
   'SELECT * FROM shiv_whatsapp_leads WHERE sender=? FOR UPDATE',
   'SELECT * FROM shiv_whatsapp_leads WHERE sender=$1 FOR UPDATE'
  ),[data.sender],connection);
  if(!row)throw new HttpError(503,'Lead storage unavailable.');
  // Replaying the same inbound event must never move the lead backwards.
  if(row.last_message_id===data.message_id)return {ok:true,unchanged:true};
  const use=(key)=>data[key]?.trim()||row[key]||'';
  const statuses=['new','contacted','qualified','human_takeover','booking_requested','closed','opted_out'];
  const old=String(row.status||'new');
  const next=data.status||old;
  const status=next==='opted_out'?'opted_out':
   ['closed','opted_out'].includes(old)?old:
   old==='human_takeover'&&next!=='opted_out'?old:
   ['human_takeover','booking_requested'].includes(next)?next:
   (old!=='new'&&next==='new'?old:statuses.includes(next)?next:old);
  await run(dialectSql(
   `UPDATE shiv_whatsapp_leads SET name=?,service=?,budget=?,timeline=?,status=?,summary=?,booking_request=?,handoff_requested=?,follow_up_at=COALESCE(?,follow_up_at),last_message_id=?,updated_at=UTC_TIMESTAMP() WHERE sender=?`,
   `UPDATE shiv_whatsapp_leads SET name=$1,service=$2,budget=$3,timeline=$4,status=$5,summary=$6,booking_request=$7,handoff_requested=$8,follow_up_at=COALESCE($9,follow_up_at),last_message_id=$10,updated_at=CURRENT_TIMESTAMP WHERE sender=$11`
  ),[
   use('name'),use('service'),use('budget'),use('timeline'),status,use('summary'),use('booking_request'),
   Boolean(data.handoff_requested||row.handoff_requested),timestamp,data.message_id,data.sender
  ],connection);
  return {ok:true,updated:true,status};
 });
}

export async function listWhatsappLeads(url,{run=query}={}){
 const pg=isPg();
 const page=Math.min(500,Math.max(1,Number.parseInt(url.searchParams.get('page')||'1',10)||1));
 const limit=40;
 const search=(url.searchParams.get('search')||'').slice(0,100);
 const filter=url.searchParams.get('status')||'';
 const wb=whereBuilder(pg);
 if(filter){if(!['new','contacted','qualified','human_takeover','booking_requested','closed','opted_out'].includes(filter))throw new HttpError(422,'Invalid lead filter');wb.add('status=?',p=>`status=${p}`,filter);}
 if(search){const pat='%'+search+'%';wb.add('(sender LIKE ? OR name LIKE ? OR service LIKE ?)',(p1,p2,p3)=>`(sender ILIKE ${p1} OR COALESCE(name,'') ILIKE ${p2} OR COALESCE(service,'') ILIKE ${p3})`,pat,pat,pat);}
 const where=wb.where()?(' '+wb.where()):'';
 const [rows,[count]]=await Promise.all([
  run('SELECT sender,name,service,budget,timeline,status,source,summary,booking_request,handoff_requested,follow_up_at,created_at,updated_at FROM shiv_whatsapp_leads'+where+' ORDER BY updated_at DESC LIMIT '+limit+' OFFSET '+((page-1)*limit),wb.values),
  run('SELECT COUNT(*) AS count FROM shiv_whatsapp_leads'+where,wb.values)]);
 return {data:rows,count:Number(count.count),page};
}

const updateSchema=z.object({sender:senderSchema,status:z.enum(['new','contacted','qualified','human_takeover','booking_requested','closed','opted_out']),follow_up_at:z.iso.datetime().nullable().optional()}).strict();
export async function updateWhatsappLead(input,{run=query}={}){
 const pg=isPg();
 const data=updateSchema.parse(input);
 const due=data.follow_up_at?new Date(data.follow_up_at).toISOString().slice(0,19).replace('T',' '):null;
 const result=await run(dialectSql(
  'UPDATE shiv_whatsapp_leads SET status=?,follow_up_at=?,updated_at=UTC_TIMESTAMP() WHERE sender=?',
  'UPDATE shiv_whatsapp_leads SET status=$1,follow_up_at=$2,updated_at=CURRENT_TIMESTAMP WHERE sender=$3 RETURNING sender'
 ),[data.status,due,data.sender]);
 if(!affectedCount(result,pg))throw new HttpError(404,'Lead not found');
 return {ok:true};
}
