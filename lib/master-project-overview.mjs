import {validCount} from './master-kpis.mjs';
export const ideaOverview=Object.freeze({state:'planned',count:null,storageAvailable:false,capabilities:['Saved ideas','ChatGPT / Gemini / Claude conversations','Research documents','Requirements and architecture','Research notes','On-hold and ready-to-start projects','Revisit reminders'],imports:['Pasted conversations','Imported exports','Explicitly supplied shared links'],privateAccessAssumed:false});
export async function masterProjectOverview(run){
 const result={published:null,drafts:null,recent:null,categories:null,activeDevelopment:null,onHold:null,ideas:ideaOverview};
 try{result.published=validCount((await run('SELECT COUNT(*) total FROM projects'))[0]?.total);}catch{}
 try{
  const rows=await run('SELECT status,COUNT(*) total FROM project_automation_drafts GROUP BY status');
  result.drafts=Object.fromEntries(['new','pending','published','rejected'].map(status=>[status,validCount(rows.find(r=>r.status===status)?.total??0)]));
 }catch{}
 try{result.recent=(await run('SELECT id,title,category,updated_at FROM projects ORDER BY updated_at DESC,id DESC LIMIT 5')).map(r=>({id:/^[1-9][0-9]{0,19}$/.test(String(r.id))?String(r.id):null,title:String(r.title).slice(0,255),category:String(r.category).slice(0,80),updatedAt:r.updated_at})).filter(r=>r.id);}catch{}
 try{result.categories=(await run('SELECT t.id,t.name,t.category,COUNT(p.id) total FROM project_types t LEFT JOIN projects p ON p.category=t.category GROUP BY t.id,t.name,t.category ORDER BY t.name LIMIT 50')).map(r=>({name:String(r.name).slice(0,80),count:validCount(r.total)}));}catch{}
 return result;
}
