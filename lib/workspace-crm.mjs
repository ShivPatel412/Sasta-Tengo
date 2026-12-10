import {z} from 'zod';
import {HttpError,query} from './db.mjs';
import {affectedCount,dialectSql,isPg,whereBuilder} from './dialect-sql.mjs';
import {validId} from './workspace-tasks.mjs';
import {formSources,landingSubjectPrefix} from './form-sources.mjs';
export const leadStages=['new','contacted','qualified','closed'];
export const leadStageSchema=z.object({lead_status:z.enum(leadStages)}).strict();
function submissionUnionSql(pg){
  if(!pg)return `(SELECT 'contacts' AS resource,id,name,email,phone,subject AS summary,lead_status,created_at,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing' ELSE 'contact' END COLLATE utf8mb4_unicode_ci AS form_source,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing' ELSE 'contact' END AS submission_kind FROM contacts WHERE is_manual=0 UNION ALL SELECT 'appointments',id,client_name,client_email,client_phone,LEFT(notes,255),lead_status,created_at,'service' COLLATE utf8mb4_unicode_ci,CASE WHEN request_data IS NOT NULL THEN 'project' WHEN appointment_date IS NOT NULL THEN 'booking' ELSE 'service' END FROM appointments) leads`;
  return `(SELECT 'contacts'::text AS resource,id,name,email,phone,subject::text AS summary,lead_status,created_at,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing'::text ELSE 'contact'::text END AS form_source,CASE WHEN subject LIKE '${landingSubjectPrefix}%' THEN 'landing'::text ELSE 'contact'::text END AS submission_kind FROM contacts WHERE is_manual IS FALSE UNION ALL SELECT 'appointments'::text,id,client_name,client_email,client_phone,LEFT(notes,255),lead_status,created_at,'service'::text,CASE WHEN request_data IS NOT NULL THEN 'project'::text WHEN appointment_date IS NOT NULL THEN 'booking'::text ELSE 'service'::text END FROM appointments) leads`;
}
export async function listLeads(url,run=query){
  const pg=isPg();
  const page=Math.min(100000,Math.max(1,Number.parseInt(url.searchParams.get('page'),10)||1));
  const search=(url.searchParams.get('search')||'').slice(0,255),stage=url.searchParams.get('stage');
  const w=whereBuilder(pg);
  const source=url.searchParams.get('source');
  if(source){if(!Object.hasOwn(formSources,source))throw new HttpError(422,'Invalid form source.');w.add('form_source=?',p=>`form_source=${p}`,source);}
  if(stage){if(!leadStages.includes(stage))throw new HttpError(422,'Invalid lead stage.');w.add('lead_status=?',p=>`lead_status=${p}`,stage);}
  if(search){w.add('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR summary LIKE ?)',(p1,p2,p3,p4)=>`(name ILIKE ${p1} OR email ILIKE ${p2} OR COALESCE(phone,'') ILIKE ${p3} OR COALESCE(summary,'') ILIKE ${p4})`,...Array(4).fill(`%${search}%`));}
  const kind=url.searchParams.get('kind');
  if(kind){
    if(!['contact','landing','project','booking','service'].includes(kind))throw new HttpError(422,'Invalid submission type.');
    w.add('submission_kind=?',p=>`submission_kind=${p}`,kind);
  }
  const from=url.searchParams.get('from'),to=url.searchParams.get('to');
  if([from,to].some(date=>date&&!z.iso.date().safeParse(date).success)||(from&&to&&from>to)||to==='9999-12-31')throw new HttpError(422,'Choose a valid date range.');
  let dateClause={where:''};
  if(pg){
    dateClause=w.range('created_at','created_at',from,to);
  }else{
    if(from)w.add('created_at>=?',null,from);
    if(to)w.add('created_at<DATE_ADD(?,INTERVAL 1 DAY)',null,to);
  }
  const union=submissionUnionSql(pg);
  const parts=[...w.clauses];
  if(dateClause.where)parts.push(dateClause.where.replace(/^WHERE /,''));
  const where=parts.length?' WHERE '+parts.join(' AND '):'';
  const [data,[count]]=await Promise.all([
    run(`SELECT * FROM ${union}${where} ORDER BY created_at DESC,id DESC,resource LIMIT 100 OFFSET ${(page-1)*100}`,w.values),
    run(`SELECT COUNT(*) AS total FROM ${union}${where}`,w.values)
  ]);
  return {data,count:Number(count.total),page};
}
export async function moveLead(resource,id,input,run=query){
  if(!['contacts','appointments'].includes(resource)||!validId(id))throw new HttpError(404,'Lead not found.');
  const {lead_status}=leadStageSchema.parse(input);
  const pg=isPg();
  const result=await run(dialectSql(`UPDATE ${resource} SET lead_status=?,updated_at=UTC_TIMESTAMP() WHERE id=?`,`UPDATE ${resource} SET lead_status=$1,updated_at=CURRENT_TIMESTAMP WHERE id=$2 RETURNING id`),[lead_status,id]);
  if(!affectedCount(result,pg))throw new HttpError(404,'Lead not found.');
  return {ok:true};
}

export async function crmOverview(run=query){
  const pg=isPg();
  const union=submissionUnionSql(pg);
  async function read(sql){try{return await run(sql);}catch{return null;}}
  const counts=await read(dialectSql(
    `SELECT
    (SELECT COUNT(*) FROM contacts) contacts,
    (SELECT COUNT(*) FROM contacts WHERE is_manual=0 AND lead_status='new') +
    (SELECT COUNT(*) FROM appointments WHERE lead_status='new') newInquiries,
    (SELECT COUNT(*) FROM contacts WHERE is_manual=0) +
    (SELECT COUNT(*) FROM appointments) submissions,
    (SELECT COUNT(*) FROM appointments WHERE appointment_date>=UTC_TIMESTAMP() AND status IN ('pending','confirmed')) upcoming`,
    `SELECT
    (SELECT COUNT(*) FROM contacts)::int AS contacts,
    ((SELECT COUNT(*) FROM contacts WHERE is_manual IS FALSE AND lead_status='new') +
    (SELECT COUNT(*) FROM appointments WHERE lead_status='new'))::int AS "newInquiries",
    ((SELECT COUNT(*) FROM contacts WHERE is_manual IS FALSE) +
    (SELECT COUNT(*) FROM appointments))::int AS submissions,
    (SELECT COUNT(*) FROM appointments WHERE appointment_date>=CURRENT_TIMESTAMP AND status IN ('pending','confirmed'))::int AS upcoming`
  ));
  const followups=await read(dialectSql(
    "SELECT COUNT(*) total FROM next_lead_conversations WHERE state='appointment_requested'",
    "SELECT COUNT(*)::int AS total FROM next_lead_conversations WHERE state='appointment_requested'"
  ));
  const distribution=await read(dialectSql(
    'SELECT submission_kind,COUNT(*) total FROM '+union+' GROUP BY submission_kind',
    'SELECT submission_kind,COUNT(*)::int AS total FROM '+union+' GROUP BY submission_kind'
  ));
  const recent=await read('SELECT resource,id,summary,submission_kind,created_at FROM '+union+' ORDER BY created_at DESC,id DESC,resource LIMIT 5');
  const activity=await read(dialectSql(
    `SELECT * FROM (
    (SELECT 'contacts' resource,id,lead_status,updated_at FROM contacts ORDER BY updated_at DESC,id DESC LIMIT 5)
    UNION ALL
    (SELECT 'appointments',id,lead_status,updated_at FROM appointments ORDER BY updated_at DESC,id DESC LIMIT 5)
  ) updates ORDER BY updated_at DESC,id DESC,resource LIMIT 5`,
    `SELECT * FROM (
    (SELECT 'contacts'::text AS resource,id,lead_status,updated_at FROM contacts ORDER BY updated_at DESC,id DESC LIMIT 5)
    UNION ALL
    (SELECT 'appointments'::text AS resource,id,lead_status,updated_at FROM appointments ORDER BY updated_at DESC,id DESC LIMIT 5)
  ) updates ORDER BY updated_at DESC,id DESC,resource LIMIT 5`
  ));
  return {counts:counts?.[0]??null,followups:followups?.[0]?.total??null,distribution,recent,activity};
}
