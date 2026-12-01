'use client';
import {useEffect,useRef,useState} from 'react';
import {adminApi as api,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {JOB_PAGE_SIZE,JOB_STATUSES,SCORE_CAPS,nextJobStep,jobLabel,jobScore,jobUrl,jobsQuery,draftText,jobActivity,localDateInput} from '../../../lib/job-hunter-view.mjs';
import {Briefcase,Search,Check,X,ExternalLink,RefreshCw,ShieldCheck,FileText,MapPin,ChevronLeft,ChevronRight} from './dashboard-icons';
import {Clock} from '@phosphor-icons/react/dist/csr/Clock';
import './job-hunter.css';

const sources=['all','linkedin','indeed','wellfound','remoteok','weworkremotely','greenhouse','lever','rss','manual'];
const tabs=['Overview','Match analysis','Documents','Activity'];
const preparationLabels={score:'Analyze match',resume:'Prepare CV',application:'Prepare application draft',interview:'Prepare interview questions'};
const sourceLabel=value=>({remoteok:'Remote OK',weworkremotely:'We Work Remotely',rss:'RSS feeds',linkedin:'LinkedIn',indeed:'Indeed',wellfound:'Wellfound',greenhouse:'Greenhouse',lever:'Lever',manual:'Manual'}[value]||'Not reported');
const statusLabel=value=>({discovered:'New',approved:'Saved for review'}[value]||jobLabel(value));
function DraftFields({value,onChange,path='Draft'}) {
  if(typeof value==='boolean')return <span className="jh-subtle">{value?'Confirmation required':'No confirmation required'}</span>;
  if(Array.isArray(value)) {
    if(value.every(v=>typeof v==='string'))return <textarea aria-label={path} rows={Math.max(2,Math.min(value.length+1,6))} value={value.join('\n')} onChange={e=>onChange(e.target.value.split('\n').filter(line=>line.trim()))}/>;
    return <div className="jh-field-list">{value.map((item,i)=><fieldset key={i}><legend>Item {i+1}</legend><DraftFields value={item} path={`${path} ${i+1}`} onChange={v=>onChange(value.map((old,j)=>j===i?v:old))}/></fieldset>)}</div>;
  }
  if(value&&typeof value==='object')return Object.entries(value).filter(([key])=>key!=='review_required').map(([key,item])=><div className="jh-field" key={key}><span>{jobLabel(key)}</span><DraftFields value={item} path={`${path} ${jobLabel(key)}`} onChange={v=>onChange({...value,[key]:v})}/></div>);
  return <textarea aria-label={path} rows={typeof value==='string'&&value.length>250?6:2} value={value??''} onChange={e=>onChange(e.target.value)}/>;
}
const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : 'Not reported';
function CompanyMark({company}) { return <span className="jh-company" aria-hidden="true">{(company||'?').slice(0,2).toUpperCase()}</span>; }
function Score({job}) {const score=jobScore(job);return <span className={`jh-match ${score && score.score>=80?'high':''}`}>{score ? `${score.score}/100 match`:'Not analyzed'}</span>;}
function Empty({title,children}) {return <div className="jh-empty"><Briefcase size={16}/><h3>{title}</h3><p>{children}</p></div>;}

export default function JobHunterDashboard({readOnly,refresh,jobId,user}) {
  const [stats,setStats]=useState(null),[jobs,setJobs]=useState([]),[total,setTotal]=useState(0);
  const [page,setPage]=useState(1),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const [source,setSource]=useState('all'),[status,setStatus]=useState(''),[match,setMatch]=useState('');
  const [selectedId,setSelectedId]=useState(jobId||null),[details,setDetails]=useState(null),[tab,setTab]=useState('Overview');
  const [loading,setLoading]=useState(true),[detailLoading,setDetailLoading]=useState(false),[configured,setConfigured]=useState(null);
  const [listError,setListError]=useState(''),[detailError,setDetailError]=useState(''),[statsError,setStatsError]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[agentOpen,setAgentOpen]=useState(false),[prompt,setPrompt]=useState(''),[tasks,setTasks]=useState([]),[taskError,setTaskError]=useState('');
  const [applyOpen,setApplyOpen]=useState(false),[appliedDate,setAppliedDate]=useState(()=>localDateInput());
  const [editing,setEditing]=useState(null),[draftInput,setDraftInput]=useState('');
  const [skill,setSkill]=useState('score'),[expanded,setExpanded]=useState(null),[progress,setProgress]=useState('');
  const actionLock=useRef(false),detailRef=useRef(null),applyRef=useRef(null),applyTrigger=useRef(null);
  const selected=details?.id===selectedId?details:jobs.find(j=>j.id===selectedId);
  const score=jobScore(selected),writable=!readOnly && configured===true;
  const pageCount=Math.max(1,Math.ceil(total/JOB_PAGE_SIZE));
  const canPrepare=writable&&!busy&&!detailLoading&&Boolean(details)&&!detailError;
  const next=nextJobStep(details);

  useEffect(()=>{if(search===query)return;const timer=setTimeout(()=>{setQuery(search);setPage(1);},300);return()=>clearTimeout(timer);},[search,query]);
  useEffect(()=>{
    const controller=new AbortController();setStatsError('');
    api('jobs?view=stats',{signal:controller.signal}).then(setStats).catch(e=>{if(!controller.signal.aborted){setStats(null);setStatsError(e.message);}});
    return()=>controller.abort();
  },[refresh,revision]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setListError('');
    api(jobsQuery({page,search:query,source,status,match}),{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      setConfigured(data.configured!==false);setJobs(data.jobs||[]);setTotal(data.total||0);
      if(page>1 && page>Math.max(1,Math.ceil((data.total||0)/JOB_PAGE_SIZE))){setPage(Math.max(1,Math.ceil((data.total||0)/JOB_PAGE_SIZE)));return;}
      setSelectedId(current=>data.jobs?.some(j=>j.id===current)?current:jobId===current?current:data.jobs?.[0]?.id||null);
    }).catch(e=>{if(!controller.signal.aborted){setListError(e.message);setJobs([]);setTotal(0);setConfigured(null);setSelectedId(null);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[page,query,source,status,match,refresh,revision,jobId]);
  useEffect(()=>{
    setDetails(null);setDetailError('');setExpanded(null);
    if(!selectedId){setDetailLoading(false);return;}
    const controller=new AbortController();setDetailLoading(true);
    api(`jobs?job_id=${encodeURIComponent(selectedId)}`,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      if(!data.job)throw new Error('Job details are not available.');setDetails(data.job);
    }).catch(e=>{if(!controller.signal.aborted)setDetailError(e.message);}).finally(()=>{if(!controller.signal.aborted)setDetailLoading(false);});
    return()=>controller.abort();
  },[selectedId,refresh,revision]);
  useEffect(()=>{
    if(!agentOpen)return;const controller=new AbortController();setTaskError('');
    api('jobs?view=tasks',{signal:controller.signal}).then(data=>setTasks(data.tasks||[])).catch(e=>{if(!controller.signal.aborted)setTaskError(e.message);});
    return()=>controller.abort();
  },[agentOpen,refresh,revision]);
  useEffect(()=>{
    if(!applyOpen)return;applyRef.current?.showModal();
    return()=>{applyRef.current?.close();applyTrigger.current?.focus();};
  },[applyOpen]);

  async function mutate(payload,message) {
    if(!writable||actionLock.current)return false;
    actionLock.current=true;setBusy(true);setError('');setNotice('');
    try {
      const result=await api('jobs',jsonRequest(['agent_task','analyze_job','generate_draft'].includes(payload.action)?'POST':'PATCH',payload));
      if(result.configured===false || result.success===false)throw new Error('This action is not configured. No change was confirmed.');
      setNotice(result.message||message);setRevision(n=>n+1);return true;
    }catch(e){setError(e.message);return false;}
    finally{actionLock.current=false;setBusy(false);}
  }
  function discardEdits(){if(editing&&!window.confirm('Discard your unsaved draft edits?'))return false;setEditing(null);setDraftInput('');return true;}
  async function prepare(kind){
    if(!canPrepare||editing&&!discardEdits())return;
    setProgress(`${preparationLabels[kind]}…`);
    const ok=await mutate({action:kind==='score'?'analyze_job':'generate_draft',job_id:selectedId,...(kind==='score'?{}:{skill:kind})},'Preparation saved');
    setProgress('');if(ok)setTab(kind==='score'?'Match analysis':'Documents');
  }
  function choose(job){if(busy||editing&&!discardEdits())return;setSelectedId(job.id);setTab('Overview');if(window.innerWidth<1100)requestAnimationFrame(()=>detailRef.current?.scrollIntoView({behavior:'instant',block:'start'}));}
  function reset(){if(busy||editing&&!discardEdits())return;setSearch('');setQuery('');setSource('all');setStatus('');setMatch('');setPage(1);}
  function download(draft){
    const url=URL.createObjectURL(new Blob([draftText(draft)],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`${jobLabel(draft.kind)}-${(selected?.company||'job').replace(/[^a-z0-9-]/gi,'-')}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setNotice('Draft downloaded as text. Review it before sending.');
  }
  function print(draft){
    const win=window.open('','_blank','width=850,height=900');
    if(!win){setError('Allow the print window to save this document as PDF.');return;}
    win.opener=null;win.document.title=`${jobLabel(draft.kind)} draft`;const pre=win.document.createElement('pre');pre.style.cssText='white-space:pre-wrap;font:14px/1.6 system-ui;padding:32px;color:#222';pre.textContent=draftText(draft);win.document.body.append(pre);win.document.close();win.focus();win.print();
  }
  function handleTabs(event,index){
    let next;if(event.key==='ArrowRight')next=(index+1)%tabs.length;if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;if(event.key==='Home')next=0;if(event.key==='End')next=tabs.length-1;
    if(next!==undefined){event.preventDefault();if(editing&&!discardEdits())return;setTab(tabs[next]);document.getElementById(`jh-tab-${next}`)?.focus();}
  }
  const metrics=[['Jobs',stats?.total],['To review',stats?.review_queue],['Applied',stats?.applications_submitted],['Interviews',stats?.interviews_scheduled]];
  return <section className="job-hunter-dashboard" aria-label="Job Hunter workspace">
    <header className="jh-heading"><div><h1>Job Hunter</h1><p>Review jobs, prepare drafts, track your next step</p></div><div className="jh-header-actions"><button className="jh-button" aria-label="Refresh jobs" onClick={()=>{if(!editing||discardEdits())setRevision(n=>n+1);}} disabled={loading||busy}><RefreshCw size={16}/>Refresh</button><a className="jh-avatar" href="/dashboard/settings" aria-label="Open profile settings">{(user?.name||'Shiv Patel').split(' ').map(s=>s[0]).slice(0,2).join('')}</a></div></header>
    <div className="jh-summary">{metrics.map(([name,value])=><article className="jh-stat" key={name}><span>{name}</span><strong>{value??'—'}</strong></article>)}</div>
    {busy&&<div className="jh-feedback" role="status">{progress||'Saving changes…'} {progress&&<span className="jh-subtle">This can take up to two minutes</span>}</div>}
    {statsError&&<div className="jh-feedback" role="status">Summary unavailable: {statsError} <button onClick={()=>setRevision(n=>n+1)}>Retry</button></div>}
    {configured===false&&<div className="jh-feedback" role="status"><ShieldCheck size={16}/><span>Job storage isn’t connected yet. Your jobs will appear here once the existing integration is configured.</span></div>}
    {readOnly&&<div className="jh-feedback"><ShieldCheck size={16}/> Review mode — you can browse and download; changes are paused.</div>}
    {notice&&<div className="jh-feedback success" role="status"><Check size={16}/>{notice}<button aria-label="Dismiss notification" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {error&&<div className="jh-feedback error" role="alert">{error}<button aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
    <div className="jh-section-heading"><h2>Opportunities <span>{loading?'…':total}</span></h2><button className="jh-button" aria-expanded={agentOpen} aria-controls="jh-agent" onClick={()=>setAgentOpen(v=>!v)}>Preparation tools</button></div>
    {agentOpen&&<section className="jh-agent" id="jh-agent"><h3>Prepare for the selected job</h3><p>{details?.title||'Select a job first'}</p><div className="jh-tools"><label htmlFor="jh-skill">Action</label><select id="jh-skill" value={skill} disabled={busy} onChange={e=>setSkill(e.target.value)}>{Object.entries(preparationLabels).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select><button className="jh-button primary" disabled={!canPrepare} onClick={()=>prepare(skill)}>Run preparation</button></div><details className="jh-requests"><summary>Notes and saved requests</summary><p>Save a note for review. Notes do not start workflows</p><form onSubmit={async e=>{e.preventDefault();if(await mutate({action:'agent_task',job_id:selectedId,message:prompt,skill:'help',reason:'Dashboard note'},'Note saved for review'))setPrompt('');}}><label className="sr-only" htmlFor="jh-prompt">Note</label><input id="jh-prompt" value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Add a note" required maxLength={3000}/><button className="jh-button" disabled={!writable||busy||!prompt.trim()}>Save note</button></form>{taskError&&<p role="alert">{taskError}</p>}<ul>{tasks.filter(t=>!selectedId||t.job_id===selectedId).slice(0,5).map(t=><li key={t.id}><span>{t.message}</span><span>{jobLabel(t.status)}</span></li>)}</ul></details></section>}
    <div className="jh-workspace">
      <section className="jh-list-panel" id="jh-listings" tabIndex={-1} aria-label="Job listings">
        <div className="jh-list-toolbar"><label className="jh-search"><Search size={16}/><span className="sr-only">Search jobs</span><input value={search} disabled={busy||!!editing} onChange={e=>setSearch(e.target.value)} placeholder="Search jobs" type="search"/></label><div className="jh-filters"><label><span>Source</span><select aria-label="Source" value={source} disabled={busy} onChange={e=>{if(editing&&!discardEdits())return;setSource(e.target.value);setPage(1);}}>{sources.map(s=><option key={s} value={s}>{s==='all'?'All sources':sourceLabel(s)}</option>)}</select></label><label><span>Status</span><select aria-label="Status" value={status} disabled={busy} onChange={e=>{if(editing&&!discardEdits())return;setStatus(e.target.value);setPage(1);}}><option value="">All statuses</option>{JOB_STATUSES.map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></label><label><span>AI match</span><select aria-label="AI match" value={match} disabled={busy} onChange={e=>{if(editing&&!discardEdits())return;setMatch(e.target.value);setPage(1);}}><option value="">Any match</option><option value="high">High · 80%+</option><option value="moderate">60–79%</option><option value="low">Below 60%</option></select></label></div></div>
        <div className="jh-results-label"><span>{loading?'Finding your opportunities…':`${total} ${total===1?'opportunity':'opportunities'}`}</span>{(search||source!=='all'||status||match)&&<button onClick={reset}>Clear filters</button>}</div>
        <div className="jh-job-list" aria-busy={loading}>
          {loading?<div className="jh-skeletons" role="status" aria-label="Loading jobs">{[1,2,3,4].map(n=><div className="jh-skeleton" key={n}><i/><i/><i/></div>)}</div>:listError?<div className="jh-empty" role="alert"><h3>Jobs couldn’t load</h3><p>{listError}</p><button className="jh-button" onClick={()=>setRevision(n=>n+1)}>Try again</button></div>:jobs.length===0?<Empty title={query||source!=='all'||status||match?'No matching opportunities':'No jobs yet'}>{query||source!=='all'||status||match?<><span>Try another search or broaden your filters.</span><button className="jh-button" onClick={reset}>Clear filters</button></>:'New jobs will appear here when your connected sources find them.'}</Empty>:jobs.map(job=><button type="button" className={`jh-job ${selectedId===job.id?'active':''}`} key={job.id} aria-pressed={selectedId===job.id} onClick={()=>choose(job)}><div className="jh-job-top"><CompanyMark company={job.company}/><span className="jh-job-title"><strong>{job.title}</strong><span>{job.company||'Company not reported'}</span></span><ChevronRight size={16}/></div><div className="jh-job-meta"><span><MapPin size={16}/>{job.location||'Location not reported'}</span><span>{sourceLabel(job.source)}</span></div><div className="jh-job-bottom"><Score job={job}/><span className="jh-status">{statusLabel(job.status)}</span></div></button>)}
        </div>
        <nav className="jh-pagination" aria-label="Job pages"><span>{total?`${(page-1)*JOB_PAGE_SIZE+1}–${Math.min(page*JOB_PAGE_SIZE,total)} of ${total}`:'0 opportunities'}</span><div><button aria-label="Previous page" disabled={loading||busy||page<=1} onClick={()=>{if(!editing||discardEdits())setPage(p=>p-1);}}><ChevronLeft size={16}/></button><span>Page {page} of {pageCount}</span><button aria-label="Next page" disabled={loading||busy||page>=pageCount} onClick={()=>{if(!editing||discardEdits())setPage(p=>p+1);}}><ChevronRight size={16}/></button></div></nav>
      </section>
      <section className="jh-detail-panel" ref={detailRef} aria-label="Selected job details">
        {!selectedId?<Empty title="Select a job">Select an opportunity to explore the role, your match and application documents.</Empty>:<>
          <div className="jh-detail-heading"><button className="jh-back-to-jobs" onClick={()=>{document.getElementById('jh-listings')?.focus({preventScroll:true});document.getElementById('jh-listings')?.scrollIntoView({behavior:'instant',block:'start'});}}><ChevronLeft size={16}/> Back to listings</button><div className="jh-detail-company"><CompanyMark company={selected?.company}/><div><span className="jh-eyebrow">{selected?.company||'JOB DETAILS'}</span><h2>{selected?.title||'Loading opportunity…'}</h2><p><MapPin size={16}/>{selected?.location||'Location not reported'}<span>·</span>{sourceLabel(selected?.source)}</p></div></div><div className="jh-detail-badges"><span className="jh-status">{statusLabel(selected?.status)||'Loading'}</span><span><Clock size={16}/> Found {date(selected?.created_at)}</span></div></div>
          <div className="jh-tabs" role="tablist" aria-label="Job details">{tabs.map((name,i)=><button key={name} id={`jh-tab-${i}`} role="tab" aria-selected={tab===name} aria-controls="jh-tab-panel" tabIndex={tab===name?0:-1} onKeyDown={e=>handleTabs(e,i)} onClick={()=>{if(!editing||discardEdits())setTab(name);}}>{name}{name==='Documents'&&details?.drafts?.length>0&&<span>{details.drafts.length}</span>}</button>)}</div>
          <div className="jh-detail-body" id="jh-tab-panel" role="tabpanel" aria-labelledby={`jh-tab-${tabs.indexOf(tab)}`} tabIndex={0} aria-busy={detailLoading}>
            {detailLoading?<div className="jh-skeletons" role="status">Loading job details…<div className="jh-skeleton"><i/><i/><i/></div></div>:detailError?<div className="jh-empty" role="alert"><h3>Details couldn’t load</h3><p>{detailError}</p><button className="jh-button" onClick={()=>setRevision(n=>n+1)}>Retry details</button></div>:details&&<>
              {tab==='Overview'&&<><div className="jh-next-step"><div><span className="jh-subtle">Next step</span><strong>{score?.eligibility==='ineligible'?'Check eligibility before preparing drafts':next.label}</strong></div><button className="jh-button" disabled={!canPrepare} onClick={()=>next.tab?setTab(next.tab):prepare(next.skill)}>{next.label}<ChevronRight size={16}/></button></div>{score&&<button className="jh-match-summary" onClick={()=>setTab('Match analysis')}><span>Match with your verified profile<small>Eligibility: {jobLabel(score.eligibility)}</small></span><strong>{score.score}<small>/100</small></strong></button>}<h3>About the role</h3><div className="jh-description">{details.description||'This source hasn’t provided a job description yet. Open the original listing for more information.'}</div>{score?.matched_skills?.length>0&&<><h3>Skills in common</h3><div className="jh-skills">{score.matched_skills.map(s=><span key={s}><Check size={16}/>{s}</span>)}</div></>}<div className="jh-role-facts"><div><span>Source</span><strong>{sourceLabel(details.source)}</strong></div><div><span>Posted</span><strong>{date(details.published_at)}</strong></div><div><span>Application status</span><strong>{statusLabel(details.status)}</strong></div><div><span>Location</span><strong>{details.location||'Not reported'}</strong></div></div></>}
              {tab==='Match analysis'&&(score?<><div className="jh-analysis-title"><div><h3>Match with your profile</h3><p>Based on your verified CV</p></div><strong>{score.score}<small>/100</small></strong></div><h3>Score breakdown</h3><div className="jh-breakdown">{Object.entries(score.breakdown||{}).map(([key,value])=><div key={key}><div><span>{jobLabel(key)}</span><strong>{value} / {SCORE_CAPS[key]||100}</strong></div><meter min="0" max={SCORE_CAPS[key]||100} value={value} aria-label={`${jobLabel(key)} score`}/></div>)}</div><h3>Matched skills</h3><div className="jh-skills">{(score.matched_skills||[]).map(s=><span key={s}><Check size={16}/>{s}</span>)}{!score.matched_skills?.length&&<p>No matched skills reported.</p>}</div>{score.gaps?.length>0&&<><h3>Gaps to review</h3><ul className="jh-bullets">{score.gaps.map(s=><li key={s}>{s}</li>)}</ul></>}<h3>Assessment</h3><ul className="jh-bullets">{(score.reasons||[]).map(r=><li key={r}>{r}</li>)}</ul><p className="jh-footnote">Eligibility: {jobLabel(score.eligibility)} · Salary fit: {jobLabel(score.salary_fit)}</p></>:<Empty title="This job hasn’t been scored yet">Compare this job with your verified CV using Analyze match below</Empty>)}
              {tab==='Documents'&&<><div className="jh-docs-intro"><h3>Application documents</h3><p>Review every draft before using it</p></div><div className="jh-document-tools">{['resume','application','interview'].map(kind=><button className="jh-button" key={kind} disabled={!canPrepare} onClick={()=>prepare(kind)}>{preparationLabels[kind]}</button>)}</div>{!details.drafts?.length?<Empty title="No drafts yet">Choose a preparation action above</Empty>:[...details.drafts].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).map(d=><article className="jh-document" key={d.id}><div className="jh-document-heading"><FileText size={16}/><h4>{d.kind==='resume'?'CV':jobLabel(d.kind)} draft</h4><span>{date(d.created_at)}</span></div><div className="jh-document-actions"><button className="jh-button" aria-expanded={expanded===d.id} onClick={()=>setExpanded(expanded===d.id?null:d.id)}>{expanded===d.id?'Hide draft':'Read draft'}</button><button className="jh-button" onClick={()=>download(d)}>Download text</button><button className="jh-button" onClick={()=>print(d)}>Print / PDF</button><button className="jh-button" disabled={!writable||busy} onClick={()=>{if(editing&&!discardEdits())return;setEditing(d);setDraftInput(structuredClone(d.content));setExpanded(null);}}>Edit draft</button></div>{expanded===d.id&&<pre className="jh-draft-preview">{draftText(d)}</pre>}{editing?.id===d.id&&<form className="jh-draft-editor" onSubmit={async e=>{e.preventDefault();if(await mutate({action:'update_draft',draft_id:d.id,content:draftInput},'Draft saved for review')){setEditing(null);setDraftInput('');}}}><DraftFields value={draftInput} path={jobLabel(d.kind)+' draft'} onChange={setDraftInput}/><div className="jh-editor-actions"><button className="jh-button primary" disabled={busy||!writable}>Save draft</button><button type="button" className="jh-button" disabled={busy} onClick={discardEdits}>Cancel</button></div></form>}</article>)}</>}
              {tab==='Activity'&&<><h3>Recorded activity</h3><p className="jh-subtle">Recorded events for this opportunity.</p><ol className="jh-timeline">{jobActivity(details).map(e=><li key={e.id}><span><Check size={16}/></span><div><strong>{e.title}</strong><time dateTime={e.at}>{date(e.at)}</time></div></li>)}</ol>{jobActivity(details).length===0&&<p>No timestamped activity is available.</p>}<label className="jh-status-control">Application status<select value={details.status} disabled={!writable||busy} onChange={e=>{if(e.target.value==='applied')setApplyOpen(true);else mutate({action:'update_status',job_id:selectedId,status:e.target.value},'Application status updated.');}}>{JOB_STATUSES.map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></label><p className="jh-footnote">Applications are recorded here after you submit externally.</p></>}
            </>}
          </div>
          {details&&!detailLoading&&!detailError&&<footer className="jh-detail-footer"><div className="jh-primary-actions">{jobUrl(details.url)?<a className="jh-button primary" href={jobUrl(details.url)} target="_blank" rel="noopener noreferrer">Open job listing <ExternalLink size={16}/></a>:<span className="jh-subtle">No listing link available</span>}<button className="jh-button" ref={applyTrigger} disabled={!writable||busy||details.status==='applied'} onClick={()=>setApplyOpen(true)}>Mark as applied</button></div><div className="jh-secondary-actions"><button disabled={!writable||busy||details.status==='approved'} onClick={()=>mutate({action:'update_status',job_id:selectedId,status:'approved'},'Job saved for review')}>{details.status==='approved'?'Saved for review':'Save for review'}</button><button disabled={!canPrepare} onClick={()=>prepare('score')}>Analyze match</button><button disabled={!writable||busy||details.status==='archived'} onClick={()=>mutate({action:'update_status',job_id:selectedId,status:'archived'},'Job archived')}>{details.status==='archived'?'Archived':'Archive'}</button></div><p><ShieldCheck size={16}/> Drafts stay here until you use them yourself</p></footer>}
        </>}
      </section>
    </div>
    {applyOpen&&<dialog className="jh-dialog" ref={applyRef} onCancel={e=>{if(busy)e.preventDefault();else setApplyOpen(false);}} aria-labelledby="jh-apply-title"><form onSubmit={async e=>{e.preventDefault();if(await mutate({action:'mark_applied',job_id:selectedId,applied_at:new Date(`${appliedDate}T12:00:00`).toISOString()},'Application recorded. No external application was submitted.'))setApplyOpen(false);}}><h2 id="jh-apply-title">Record an application</h2><p>This records an application you submitted on the employer’s website.</p><label htmlFor="jh-applied-date">Application date</label><input type="date" id="jh-applied-date" value={appliedDate} max={localDateInput()} onChange={e=>setAppliedDate(e.target.value)} required/><div><button type="button" className="jh-button" disabled={busy} onClick={()=>setApplyOpen(false)}>Cancel</button><button className="jh-button primary" disabled={busy||!writable}>Record application</button></div></form></dialog>}
  </section>;
}
