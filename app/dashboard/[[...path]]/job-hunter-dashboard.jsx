'use client';
import {useEffect,useRef,useState} from 'react';
import {adminApi as api,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {JOB_PAGE_SIZE,JOB_STATUSES,SCORE_CAPS,nextJobStep,jobLabel,jobScore,jobUrl,jobsQuery,draftText,jobActivity,localDateInput} from '../../../lib/job-hunter-view.mjs';
import {Briefcase,Search,Check,X,ExternalLink,RefreshCw,ShieldCheck,FileText,MapPin,ChevronLeft,ChevronRight} from './dashboard-icons';
import {Clock} from '@phosphor-icons/react/dist/csr/Clock';
import './job-hunter.css';

const tabs=['Overview','Match analysis','Documents','Activity'];
const preparationLabels={score:'Analyze match',resume:'Prepare CV',application:'Prepare application draft',interview:'Prepare interview questions'};
const sourceLabels={remoteok:'Remote OK',weworkremotely:'We Work Remotely',rss:'RSS feeds',linkedin:'LinkedIn',indeed:'Indeed',wellfound:'Wellfound',greenhouse:'Greenhouse',lever:'Lever',manual:'Manual'};
const sourceLabel=value=>sourceLabels[value]||'Not reported';
const emptyFilters={location:'',role:'',source:'',match:''};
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
function Empty({title,children}) {return <div className="jh-empty"><Briefcase size={16}/><h3>{title}</h3>{children&&<div>{children}</div>}</div>;}

export default function JobHunterDashboard({readOnly,refresh,jobId}) {
  const [stats,setStats]=useState(null),[jobs,setJobs]=useState([]),[total,setTotal]=useState(0);
  const [page,setPage]=useState(1),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const [group,setGroup]=useState(''),[filters,setFilters]=useState(emptyFilters);
  const [selectedId,setSelectedId]=useState(jobId||null),[details,setDetails]=useState(null),[tab,setTab]=useState('Overview');
  const [loading,setLoading]=useState(true),[detailLoading,setDetailLoading]=useState(false),[configured,setConfigured]=useState(null);
  const [listError,setListError]=useState(''),[detailError,setDetailError]=useState(''),[statsError,setStatsError]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false), [importDetails,setImportDetails]=useState(false),[importError,setImportError]=useState('');
  const [applyOpen,setApplyOpen]=useState(false),[appliedDate,setAppliedDate]=useState(()=>localDateInput());
  const [editing,setEditing]=useState(null),[draftInput,setDraftInput]=useState('');
  const [expanded,setExpanded]=useState(null),[progress,setProgress]=useState('');
  const filterForm=useRef(null),importedId=useRef(null),actionLock=useRef(false),detailRef=useRef(null),applyRef=useRef(null),applyTrigger=useRef(null),importRef=useRef(null);
  const selected=details?.id===selectedId?details:jobs.find(j=>j.id===selectedId);
  const score=jobScore(selected),writable=!readOnly && configured===true;
  const pageCount=Math.max(1,Math.ceil(total/JOB_PAGE_SIZE));
  const canPrepare=writable&&!busy&&!detailLoading&&Boolean(details)&&!detailError;
  const next=nextJobStep(details);
  const filterCount=Object.values(filters).filter(Boolean).length;

  useEffect(()=>{if(search===query)return;const timer=setTimeout(()=>{setQuery(search);setPage(1);},300);return()=>clearTimeout(timer);},[search,query]);
  useEffect(()=>{
    const controller=new AbortController();setStatsError('');
    api('jobs?view=stats',{signal:controller.signal}).then(setStats).catch(e=>{if(!controller.signal.aborted){setStats(null);setStatsError(e.message);}});
    return()=>controller.abort();
  },[refresh,revision]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setListError('');
    api(jobsQuery({page,search:query,group,...filters}),{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted)return;
      setConfigured(data.configured!==false);setJobs(data.jobs||[]);setTotal(data.total||0);
      if(page>1 && page>Math.max(1,Math.ceil((data.total||0)/JOB_PAGE_SIZE))){setPage(Math.max(1,Math.ceil((data.total||0)/JOB_PAGE_SIZE)));return;}
      setSelectedId(current=>data.jobs?.some(j=>j.id===current)?current:current&&!group&&!query&&!filterCount&&(jobId===current||importedId.current===current)?current:data.jobs?.[0]?.id||null);
    }).catch(e=>{if(!controller.signal.aborted){setListError(e.message);setJobs([]);setTotal(0);setConfigured(null);setSelectedId(null);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[page,query,group,filters,filterCount,refresh,revision,jobId]);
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
  function chooseGroup(value){
    if(busy||editing&&!discardEdits())return;
    if(group!==value){setGroup(value);setSelectedId(null);setTab('Overview');setPage(1);}
  }
  function applyFilters(event){
    event.preventDefault();
    if(busy||editing&&!discardEdits())return;
    const data=new FormData(event.currentTarget);
    setFilters({
      location:data.get('location').trim(),
      role:data.get('role').trim(),
      source:data.get('source'),
      match:data.get('match')
    });
    setPage(1);
  }
  function clearFilters(){
    if(busy||editing&&!discardEdits())return;
    filterForm.current?.reset();
    setFilters(emptyFilters);
    setPage(1);
  }
  async function importLink(event){
    event.preventDefault();
    if(!writable||actionLock.current)return;
    const input=Object.fromEntries(new FormData(event.currentTarget));
    actionLock.current=true;setBusy(true);setImportError('');
    try {
      const result=await api('jobs',jsonRequest('POST',{action:'import_link',...input}));
      if(result.needs_details){setImportDetails(true);return;}
      importRef.current.close();
      filterForm.current?.reset();setFilters(emptyFilters);
      setGroup('');setSearch('');setQuery('');setPage(1);setTab('Overview');
      importedId.current=result.job_id;setSelectedId(result.job_id);setNotice(result.message);setRevision(n=>n+1);
    }catch(e){setImportError(e.message);}
    finally{actionLock.current=false;setBusy(false);}
  }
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
  const metrics=[['','Jobs',stats?.total],['review','To review',stats?.review_queue],['applied','Applied',stats?.applications_submitted],['interviews','Interviews',stats?.interviews_scheduled]];
  return <section className="job-hunter-dashboard" aria-label="Job Hunter workspace">
    <header className="jh-heading"><div><h1>Job Hunter</h1></div><div className="jh-header-actions"><button className="jh-button" aria-label="Refresh jobs" onClick={()=>{if(!editing||discardEdits())setRevision(n=>n+1);}} disabled={loading||busy}><RefreshCw size={16}/>Refresh</button><button className="jh-button primary" disabled={!writable||busy} onClick={()=>{if(!editing||discardEdits())importRef.current.showModal();}}>Add job link</button></div></header>
    <div className="jh-summary">{metrics.map(([value,name,count])=><button type="button" className="jh-stat" key={name} aria-pressed={group===value} aria-controls="jh-listings" disabled={busy} onClick={()=>chooseGroup(value)}><span>{name}</span><strong>{count??'—'}</strong></button>)}</div>
    {busy&&<div className="jh-feedback" role="status">{progress||'Saving changes…'} {progress&&<span className="jh-subtle">This can take up to two minutes</span>}</div>}
    {statsError&&<div className="jh-feedback" role="status">Summary unavailable: {statsError} <button onClick={()=>setRevision(n=>n+1)}>Retry</button></div>}
    {configured===false&&<div className="jh-feedback" role="status"><ShieldCheck size={16}/><span>Job storage is disconnected.</span></div>}
    {notice&&<div className="jh-feedback success" role="status"><Check size={16}/>{notice}<button aria-label="Dismiss notification" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {error&&<div className="jh-feedback error" role="alert">{error}<button aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
    <div className="jh-workspace">
      <section className="jh-list-panel" id="jh-listings" tabIndex={-1} aria-label="Job listings">
        <div className="jh-list-toolbar"><label className="jh-search"><Search size={16}/><span className="sr-only">Search jobs</span><input value={search} disabled={busy||!!editing} onChange={e=>setSearch(e.target.value)} placeholder="Search jobs" type="search"/></label>
          <details className="jh-filter-panel">
            <summary>Filters{filterCount>0?` (${filterCount})`:''}</summary>
            <form ref={filterForm} onSubmit={applyFilters}>
              <div className="jh-filters">
                <label><span>Location</span><input name="location" placeholder="e.g. India or remote" maxLength={250}/></label>
                <label><span>Role</span><input name="role" placeholder="e.g. Frontend engineer" maxLength={250}/></label>
                <label><span>Match score</span><select name="match">
                  <option value="">Any score</option><option value="high">80–100</option><option value="moderate">60–79</option><option value="low">0–59</option>
                </select></label>
                <label><span>Source</span><select name="source"><option value="">All sources</option>
                  {Object.entries(sourceLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}
                </select></label>
              </div>
              <button className="jh-button" disabled={busy}>Apply filters</button>
            </form>
          </details>
        </div>
        <div className="jh-results-label" aria-live="polite">{loading?'Loading…':`${total} ${total===1?'job':'jobs'}`}{filterCount>0&&<button type="button" disabled={busy} onClick={clearFilters}>Clear filters</button>}</div>
        <div className="jh-job-list" aria-busy={loading}>
          {loading?<div className="jh-skeletons" role="status" aria-label="Loading jobs">{[1,2,3,4].map(n=><div className="jh-skeleton" key={n}><i/><i/><i/></div>)}</div>:listError?<div className="jh-empty" role="alert"><h3>Jobs couldn’t load</h3><p>{listError}</p><button className="jh-button" onClick={()=>setRevision(n=>n+1)}>Try again</button></div>:jobs.length===0?<Empty title={query||group||filterCount?'No matching jobs':'No jobs yet'}/>:jobs.map(job=><button type="button" className={`jh-job ${selectedId===job.id?'active':''}`} key={job.id} aria-pressed={selectedId===job.id} onClick={()=>choose(job)}><div className="jh-job-top"><CompanyMark company={job.company}/><span className="jh-job-title"><strong>{job.title}</strong><span>{job.company||'Company not reported'}</span></span><ChevronRight size={16}/></div><div className="jh-job-meta"><span><MapPin size={16}/>{job.location||'Location not reported'}</span><span>{sourceLabel(job.source)}</span></div><div className="jh-job-bottom"><Score job={job}/><span className="jh-status">{statusLabel(job.status)}</span></div></button>)}
        </div>
        <nav className="jh-pagination" aria-label="Job pages"><span>{total?`${(page-1)*JOB_PAGE_SIZE+1}–${Math.min(page*JOB_PAGE_SIZE,total)} of ${total}`:'0 opportunities'}</span><div><button aria-label="Previous page" disabled={loading||busy||page<=1} onClick={()=>{if(!editing||discardEdits())setPage(p=>p-1);}}><ChevronLeft size={16}/></button><span>Page {page} of {pageCount}</span><button aria-label="Next page" disabled={loading||busy||page>=pageCount} onClick={()=>{if(!editing||discardEdits())setPage(p=>p+1);}}><ChevronRight size={16}/></button></div></nav>
      </section>
      <section className="jh-detail-panel" ref={detailRef} aria-label="Selected job details">
        {!selectedId?<Empty title="Select a job"/>:<>
          <div className="jh-detail-heading"><button className="jh-back-to-jobs" onClick={()=>{document.getElementById('jh-listings')?.focus({preventScroll:true});document.getElementById('jh-listings')?.scrollIntoView({behavior:'instant',block:'start'});}}><ChevronLeft size={16}/> Back to listings</button><div className="jh-detail-company"><CompanyMark company={selected?.company}/><div><span className="jh-eyebrow">{selected?.company||'JOB DETAILS'}</span><h2>{selected?.title||'Loading opportunity…'}</h2><p><MapPin size={16}/>{selected?.location||'Location not reported'}<span>·</span>{sourceLabel(selected?.source)}</p></div></div><div className="jh-detail-badges"><span className="jh-status">{statusLabel(selected?.status)||'Loading'}</span><span><Clock size={16}/> Found {date(selected?.created_at)}</span></div></div>
          <div className="jh-tabs" role="tablist" aria-label="Job details">{tabs.map((name,i)=><button key={name} id={`jh-tab-${i}`} role="tab" aria-selected={tab===name} aria-controls="jh-tab-panel" tabIndex={tab===name?0:-1} onKeyDown={e=>handleTabs(e,i)} onClick={()=>{if(!editing||discardEdits())setTab(name);}}>{name}{name==='Documents'&&details?.drafts?.length>0&&<span>{details.drafts.length}</span>}</button>)}</div>
          <div className="jh-detail-body" id="jh-tab-panel" role="tabpanel" aria-labelledby={`jh-tab-${tabs.indexOf(tab)}`} tabIndex={0} aria-busy={detailLoading}>
            {detailLoading?<div className="jh-skeletons" role="status">Loading job details…<div className="jh-skeleton"><i/><i/><i/></div></div>:detailError?<div className="jh-empty" role="alert"><h3>Details couldn’t load</h3><p>{detailError}</p><button className="jh-button" onClick={()=>setRevision(n=>n+1)}>Retry details</button></div>:details&&<>
              {tab==='Overview'&&<><div className="jh-next-step"><div><span className="jh-subtle">Next step</span><strong>{score?.eligibility==='ineligible'?'Check eligibility before preparing drafts':next.label}</strong></div><button className="jh-button" disabled={!canPrepare} onClick={()=>next.tab?setTab(next.tab):prepare(next.skill)}>{next.label}<ChevronRight size={16}/></button></div>{score&&<button className="jh-match-summary" onClick={()=>setTab('Match analysis')}><span>Match with your verified profile<small>Eligibility: {jobLabel(score.eligibility)}</small></span><strong>{score.score}<small>/100</small></strong></button>}<h3>About the role</h3><div className="jh-description">{details.description||'No job description.'}</div>{score?.matched_skills?.length>0&&<><h3>Skills in common</h3><div className="jh-skills">{score.matched_skills.map(s=><span key={s}><Check size={16}/>{s}</span>)}</div></>}</>}
              {tab==='Match analysis'&&(score?<><div className="jh-analysis-title"><div><h3>CV match</h3></div><strong>{score.score}<small>/100</small></strong></div><h3>Score breakdown</h3><div className="jh-breakdown">{Object.entries(score.breakdown||{}).map(([key,value])=><div key={key}><div><span>{jobLabel(key)}</span><strong>{value} / {SCORE_CAPS[key]||100}</strong></div><meter min="0" max={SCORE_CAPS[key]||100} value={value} aria-label={`${jobLabel(key)} score`}/></div>)}</div><h3>Matched skills</h3><div className="jh-skills">{(score.matched_skills||[]).map(s=><span key={s}><Check size={16}/>{s}</span>)}{!score.matched_skills?.length&&<p>No matched skills reported.</p>}</div>{score.gaps?.length>0&&<><h3>Gaps to review</h3><ul className="jh-bullets">{score.gaps.map(s=><li key={s}>{s}</li>)}</ul></>}<h3>Assessment</h3><ul className="jh-bullets">{(score.reasons||[]).map(r=><li key={r}>{r}</li>)}</ul><p className="jh-footnote">Eligibility: {jobLabel(score.eligibility)} · Salary fit: {jobLabel(score.salary_fit)}</p></>:<Empty title="This job hasn’t been scored yet">Compare this job with your verified CV using Analyze match below</Empty>)}
              {tab==='Documents'&&<><p>Review drafts before use.</p><div className="jh-document-tools">{['resume','application','interview'].map(kind=><button className="jh-button" key={kind} disabled={!canPrepare} onClick={()=>prepare(kind)}>{preparationLabels[kind]}</button>)}</div>{!details.drafts?.length?<Empty title="No drafts"/>:[...details.drafts].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).map(d=><article className="jh-document" key={d.id}><div className="jh-document-heading"><FileText size={16}/><h4>{d.kind==='resume'?'CV':jobLabel(d.kind)} draft</h4><span>{date(d.created_at)}</span></div><div className="jh-document-actions"><button className="jh-button" aria-expanded={expanded===d.id} onClick={()=>setExpanded(expanded===d.id?null:d.id)}>{expanded===d.id?'Hide draft':'Read draft'}</button><button className="jh-button" onClick={()=>download(d)}>Download text</button><button className="jh-button" onClick={()=>print(d)}>Print / PDF</button><button className="jh-button" disabled={!writable||busy} onClick={()=>{if(editing&&!discardEdits())return;setEditing(d);setDraftInput(structuredClone(d.content));setExpanded(null);}}>Edit draft</button></div>{expanded===d.id&&<pre className="jh-draft-preview">{draftText(d)}</pre>}{editing?.id===d.id&&<form className="jh-draft-editor" onSubmit={async e=>{e.preventDefault();if(await mutate({action:'update_draft',draft_id:d.id,content:draftInput},'Draft saved for review')){setEditing(null);setDraftInput('');}}}><DraftFields value={draftInput} path={jobLabel(d.kind)+' draft'} onChange={setDraftInput}/><div className="jh-editor-actions"><button className="jh-button primary" disabled={busy||!writable}>Save draft</button><button type="button" className="jh-button" disabled={busy} onClick={discardEdits}>Cancel</button></div></form>}</article>)}</>}
              {tab==='Activity'&&<><h3>Timeline</h3><ol className="jh-timeline">{jobActivity(details).map(e=><li key={e.id}><span><Check size={16}/></span><div><strong>{e.title}</strong><time dateTime={e.at}>{date(e.at)}</time></div></li>)}</ol>{jobActivity(details).length===0&&<p>No activity.</p>}<label className="jh-status-control">Application status<select value={details.status} disabled={!writable||busy} onChange={e=>{if(e.target.value==='applied')setApplyOpen(true);else mutate({action:'update_status',job_id:selectedId,status:e.target.value},'Application status updated.');}}>{JOB_STATUSES.map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></label></>}
            </>}
          </div>
          {details&&!detailLoading&&!detailError&&<footer className="jh-detail-footer"><div className="jh-primary-actions">{jobUrl(details.url)?<a className="jh-button primary" href={jobUrl(details.url)} target="_blank" rel="noopener noreferrer">Open job listing <ExternalLink size={16}/></a>:<span className="jh-subtle">No listing link available</span>}<button className="jh-button" ref={applyTrigger} disabled={!writable||busy||details.status==='applied'} onClick={()=>setApplyOpen(true)}>Mark as applied</button></div><div className="jh-secondary-actions"><button disabled={!writable||busy||details.status==='approved'} onClick={()=>mutate({action:'update_status',job_id:selectedId,status:'approved'},'Job saved for review')}>{details.status==='approved'?'Saved for review':'Save for review'}</button><button disabled={!canPrepare} onClick={()=>prepare('score')}>Analyze match</button><button disabled={!writable||busy||details.status==='archived'} onClick={()=>mutate({action:'update_status',job_id:selectedId,status:'archived'},'Job archived')}>{details.status==='archived'?'Archived':'Archive'}</button></div></footer>}
        </>}
      </section>
    </div>
    <dialog className="jh-dialog" ref={importRef} aria-labelledby="jh-import-title" onClose={()=>{importRef.current?.querySelector('form').reset();setImportDetails(false);setImportError('');}} onCancel={e=>{if(busy)e.preventDefault();}}>
      <form onSubmit={importLink}>
        <h2 id="jh-import-title">Add job link</h2>
        <label htmlFor="jh-import-url">Job posting URL</label>
        <input type="url" id="jh-import-url" name="url" maxLength={2048} required readOnly={busy||importDetails}/>
        {importDetails&&<>
          <p>Paste the listing details to add and analyze this job.</p>
          <label htmlFor="jh-import-job-title">Job title</label><input id="jh-import-job-title" name="title" required maxLength={250} readOnly={busy}/>
          <label htmlFor="jh-import-company">Company</label><input id="jh-import-company" name="company" maxLength={250} readOnly={busy}/>
          <label htmlFor="jh-import-description">Job description</label><textarea id="jh-import-description" name="description" rows={5} required maxLength={16000} readOnly={busy}/>
        </>}
        {importError&&<p role="alert">{importError}</p>}
        <div><button type="button" className="jh-button" disabled={busy} onClick={()=>importRef.current.close()}>Cancel</button><button className="jh-button primary" disabled={busy||!writable}>{busy?'Adding job…':'Add and analyze'}</button></div>
      </form>
    </dialog>
    {applyOpen&&<dialog className="jh-dialog" ref={applyRef} onCancel={e=>{if(busy)e.preventDefault();else setApplyOpen(false);}} aria-labelledby="jh-apply-title"><form onSubmit={async e=>{e.preventDefault();if(await mutate({action:'mark_applied',job_id:selectedId,applied_at:new Date(`${appliedDate}T12:00:00`).toISOString()},'Application recorded. No external application was submitted.'))setApplyOpen(false);}}><h2 id="jh-apply-title">Record an application</h2><p>Use the date you applied on the employer’s site.</p><label htmlFor="jh-applied-date">Application date</label><input type="date" id="jh-applied-date" value={appliedDate} max={localDateInput()} onChange={e=>setAppliedDate(e.target.value)} required/><div><button type="button" className="jh-button" disabled={busy} onClick={()=>setApplyOpen(false)}>Cancel</button><button className="jh-button primary" disabled={busy||!writable}>Record application</button></div></form></dialog>}
  </section>;
}
