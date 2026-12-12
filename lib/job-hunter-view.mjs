export const JOB_GROUPS = Object.freeze({
  review: ['discovered', 'scored', 'draft_ready'],
  applied: ['applied', 'interview', 'offer'],
  interviews: ['interview']
});
export const JOB_PAGE_SIZE = 6;
export const JOB_STATUSES = ['discovered','scored','draft_ready','approved','applied','interview','offer','rejected','archived'];
export function localDateInput(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export const jobLabel = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
export function jobScore(job) {
  const score = Array.isArray(job?.scores) ? job.scores[0] : job?.scores;
  return score && typeof score.score === 'number' && Number.isFinite(score.score) ? score : null;
}
export function jobUrl(value) {
  try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}
export function jobsQuery({page=1,search='',source='',status='',match='',group='',location='',role=''}) {
  const params = new URLSearchParams({page:String(page),limit:String(JOB_PAGE_SIZE)});
  if(search.trim()) params.set('search',search.trim());
  if(source && source !== 'all') params.set('source',source);
  if(location.trim()) params.set('location',location.trim());
  if(role.trim()) params.set('role',role.trim());
  if(group) params.set('group',group);
  if(status) params.set('status',status);
  if(match==='high') params.set('score_min','80');
  if(match==='moderate') { params.set('score_min','60'); params.set('score_max','79'); }
  if(match==='low') params.set('score_max','59');
  return `jobs?${params}`;
}
export function draftText(draft) {
  function format(value) {
    if(Array.isArray(value))return value.map(item=>typeof item==='string'?`• ${item}`:format(item)).join('\n\n');
    if(value&&typeof value==='object')return Object.entries(value).filter(([key])=>key!=='review_required').map(([key,item])=>`${jobLabel(key)}${typeof item==='boolean'?`: ${item?'Yes':'No'}`:`\n${format(item)}`}`).join('\n\n');
    return value==null?'':String(value);
  }
  return `${jobLabel(draft.kind)} draft — review before use\n\n${format(draft.content||{})}`;
}

export const SCORE_CAPS={skills:35,experience:20,location:20,salary:15,role:10};
export function nextJobStep(job) {
  if(!jobScore(job))return {skill:'score',label:'Analyze match'};
  if(!(job?.drafts||[]).some(d=>d.kind==='resume'))return {skill:'resume',label:'Prepare CV'};
  if(!(job?.drafts||[]).some(d=>d.kind==='application'))return {skill:'application',label:'Prepare application draft'};
  return {tab:'Documents',label:'Review documents'};
}
export function jobActivity(job) {
  if(!job) return [];
  return [
    {id:'discovered',title:'Job discovered',at:job.created_at},
    {id:'applied',title:'Marked as applied',at:job.applied_at},
    ...(job.scores || []).map((s,i)=>({id:`score-${s.id || i}`,title:'Match analysis saved',at:s.updated_at||s.created_at})),
    ...(job.drafts || []).map(d=>({id:`draft-${d.id}`,title:`${jobLabel(d.kind)} draft created`,at:d.created_at})),
    ...(job.reminders || []).map(r=>({id:`reminder-${r.id}`,title:'Follow-up reminder saved',at:r.created_at}))
  ].filter(e=>e.at && Number.isFinite(Date.parse(e.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}
