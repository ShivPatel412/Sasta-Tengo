import {z} from 'zod';
import {HttpError,query} from './db.mjs';
import {validId} from './workspace-tasks.mjs';
import {formSources,landingSubjectPrefix} from './form-sources.mjs';
export const leadStages=['new','contacted','qualified','closed'];
export const leadStageSchema=z.object({lead_status:z.enum(leadStages)}).strict();
const submissionUnion=`(SELECT 'contacts' AS resource,id,name,email,phone,subject AS summary,lead_status,created_at,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing' ELSE 'contact' END COLLATE utf8mb4_unicode_ci AS form_source,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing' ELSE 'contact' END AS submission_kind FROM contacts WHERE is_manual=0 UNION ALL SELECT 'appointments',id,client_name,client_email,client_phone,LEFT(notes,255),lead_status,created_at,'service' COLLATE utf8mb4_unicode_ci,CASE WHEN request_data IS NOT NULL THEN 'project' WHEN appointment_date IS NOT NULL THEN 'booking' ELSE 'service' END FROM appointments) leads`;
export async function listLeads(url,run=query){
  const page=Math.min(100000,Math.max(1,Number.parseInt(url.searchParams.get('page'),10)||1));
  const search=(url.searchParams.get('search')||'').slice(0,255),stage=url.searchParams.get('stage');
  const clauses=[],values=[];
  const source=url.searchParams.get('source');
  if(source){if(!Object.hasOwn(formSources,source))throw new HttpError(422,'Invalid form source.');clauses.push('form_source=?');values.push(source);}
  if(stage){if(!leadStages.includes(stage))throw new HttpError(422,'Invalid lead stage.');clauses.push('lead_status=?');values.push(stage);}
  if(search){clauses.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR summary LIKE ?)');values.push(...Array(4).fill(`%${search}%`));}
  const kind=url.searchParams.get('kind');
  if(kind){
    if(!['contact','landing','project','booking','service'].includes(kind))throw new HttpError(422,'Invalid submission type.');
    clauses.push('submission_kind=?');values.push(kind);
  }
  const from=url.searchParams.get('from'),to=url.searchParams.get('to');
  if([from,to].some(date=>date&&!z.iso.date().safeParse(date).success)||(from&&to&&from>to)||to==='9999-12-31')throw new HttpError(422,'Choose a valid date range.');
  if(from){clauses.push('created_at>=?');values.push(from);}
  if(to){clauses.push('created_at<DATE_ADD(?,INTERVAL 1 DAY)');values.push(to);}
  const union=submissionUnion;
  const where=clauses.length?' WHERE '+clauses.join(' AND '):'';
  const [data,[count]]=await Promise.all([
    run(`SELECT * FROM ${union}${where} ORDER BY created_at DESC,id DESC,resource LIMIT 100 OFFSET ${(page-1)*100}`,values),
    run(`SELECT COUNT(*) AS total FROM ${union}${where}`,values)
  ]);
  return {data,count:Number(count.total),page};
}
export async function moveLead(resource,id,input,run=query){
  if(!['contacts','appointments'].includes(resource)||!validId(id))throw new HttpError(404,'Lead not found.');
  const {lead_status}=leadStageSchema.parse(input);
  const result=await run(`UPDATE ${resource} SET lead_status=?,updated_at=UTC_TIMESTAMP() WHERE id=?`,[lead_status,id]);
  if(!result.affectedRows)throw new HttpError(404,'Lead not found.');
  return {ok:true};
}

export async function crmOverview(run=query){
  async function read(sql){try{return await run(sql);}catch{return null;}}
  const counts=await read(`SELECT
    (SELECT COUNT(*) FROM contacts) contacts,
    (SELECT COUNT(*) FROM contacts WHERE is_manual=0 AND lead_status='new') +
    (SELECT COUNT(*) FROM appointments WHERE lead_status='new') newInquiries,
    (SELECT COUNT(*) FROM contacts WHERE is_manual=0) +
    (SELECT COUNT(*) FROM appointments) submissions,
    (SELECT COUNT(*) FROM appointments WHERE appointment_date>=UTC_TIMESTAMP() AND status IN ('pending','confirmed')) upcoming`);
  const followups=await read("SELECT COUNT(*) total FROM next_lead_conversations WHERE state='appointment_requested'");
  const distribution=await read('SELECT submission_kind,COUNT(*) total FROM '+submissionUnion+' GROUP BY submission_kind');
  const recent=await read('SELECT resource,id,summary,submission_kind,created_at FROM '+submissionUnion+' ORDER BY created_at DESC,id DESC,resource LIMIT 5');
  const activity=await read(`SELECT * FROM (
    (SELECT 'contacts' resource,id,lead_status,updated_at FROM contacts ORDER BY updated_at DESC,id DESC LIMIT 5)
    UNION ALL
    (SELECT 'appointments',id,lead_status,updated_at FROM appointments ORDER BY updated_at DESC,id DESC LIMIT 5)
  ) updates ORDER BY updated_at DESC,id DESC,resource LIMIT 5`);
  return {counts:counts?.[0]??null,followups:followups?.[0]?.total??null,distribution,recent,activity};
}
