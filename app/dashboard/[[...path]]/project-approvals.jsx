'use client';
import {useEffect,useRef,useState} from 'react';
import {adminApi as api,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {ArrowRight,Check,ExternalLink,RefreshCw,X} from './dashboard-icons';
import {InventoryMetrics,useProjectInventory} from './project-inventory';
import {dateLabel,safeLink} from '../../../lib/dashboard.mjs';

function Draft({row,categories,readOnly,onChanged,local}){
  const [project,setProject]=useState(row.payload),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const proof=row.provenance;
  async function review(action){
    if(action==='publish'&&!window.confirm(local?'Approve these details and images to the LOCAL portfolio copy? Your public website will not change.':'Publish these details and images to your public portfolio website?'))return;
    setBusy(true);setError('');
    try{await api('project-drafts/'+row.id,jsonRequest('POST',{revision:row.revision,action,project}));await onChanged(row,action);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <article className="workspace-panel approval-card">
    <div className="panel-heading"><div><h2>{project.title}</h2><small>{row.repository}</small></div>{row.project_id&&<span className="badge">Existing project</span>}</div>
    <div className="approval-media"><figure><img src={project.poster} alt={(proof.cover_status==='unavailable'?'Repository preview for ':'AI cover for ')+project.title}/><figcaption>{proof.cover_status==='unavailable'?'Repository preview · AI cover pending':'AI cover · '+proof.image_model}</figcaption></figure>{(project.gallery||[]).map(src=><figure key={src}><img src={src} alt={'Browser screenshot of '+project.title}/><figcaption>Real website capture · {dateLabel(proof.captured_at,true)}</figcaption></figure>)}</div>
    <p className="panel-footnote">Generated {dateLabel(proof.generated_at,true)} · revision {row.revision.slice(0,12)}</p>
    <div className="approval-links">{[['Repository',project.github_url],['Live website',project.live_url]].filter(([,url])=>safeLink(url)).map(([label,url])=><a href={url} key={label} target="_blank" rel="noopener noreferrer">{label}<ExternalLink size={16} aria-hidden="true"/></a>)}</div>
    {proof.warnings.map(w=><p key={w} className="connection-notice">{w}</p>)}
    <fieldset disabled={busy||readOnly} className="approval-fields"><label>Title<input value={project.title} maxLength={255} onChange={e=>setProject({...project,title:e.target.value})}/></label><label>Description<textarea value={project.description} maxLength={10000} rows={6} onChange={e=>setProject({...project,description:e.target.value})}/></label><div className="approval-field-grid"><label>Project type<select value={project.category} onChange={e=>setProject({...project,category:e.target.value})}>{categories.map(c=><option key={c.category} value={c.category}>{c.name}</option>)}</select></label><label>Technologies, one per line<textarea value={project.technologies.join('\n')} rows={3} onChange={e=>setProject({...project,technologies:e.target.value.split('\n')})}/></label></div></fieldset>
    {error&&<p role="alert" className="feedback error">{error}</p>}
    <div className="approval-actions"><button className="button secondary" disabled={busy||readOnly} onClick={()=>review('save')}>Save draft</button><button className="button primary" disabled={busy||readOnly||proof.cover_status==='unavailable'} onClick={()=>review('publish')}><Check size={18} aria-hidden="true"/>{local?'Approve to local portfolio':'Publish to portfolio'}</button><button className="button secondary" disabled={busy||readOnly} onClick={()=>review('reject')}><X size={18} aria-hidden="true"/>Reject</button></div>
  </article>;
}
export default function ProjectApprovals({readOnly,local=false}){
  const [rows,setRows]=useState([]),[categories,setCategories]=useState([]),[worker,setWorker]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const [inventoryRevision,setInventoryRevision]=useState(0);
  const {inventory,loading:inventoryLoading,error:inventoryError}=useProjectInventory(inventoryRevision);
  const loadVersion=useRef(0);
  const pending=inventory?.pending??[];
  const pendingNames=new Set(pending.map(repo=>repo.repository.toLowerCase()));
  const draftByRepo=new Map(rows.map(row=>[row.repository.toLowerCase(),row]));
  const drawDraft=row=><Draft key={row.id+row.revision+row.updated_at} row={row}
    categories={categories} readOnly={readOnly} onChanged={onReviewed} local={local}/>;
  async function load(){
    const version=++loadVersion.current;
    const results=await Promise.allSettled([api('project-drafts'),api('categories'),...(local?[api('project-worker')]:[])]);
    if(version!==loadVersion.current)return;
    if(results[0].status==='fulfilled'){setRows(results[0].value.data);setLoaded(true);}
    if(results[1].status==='fulfilled')setCategories(results[1].value);
    if(results[2]?.status==='fulfilled')setWorker(results[2].value);
    setError(results.filter(r=>r.status==='rejected').map(r=>r.reason.message).join(' '));
  }
  async function onReviewed(row,action){
    if(action!=='save')setRows(current=>current.filter(draft=>draft.id!==row.id||draft.revision!==row.revision));
    if(action!=='save')setInventoryRevision(n=>n+1);
    await load();
  }
  useEffect(()=>{load();},[]);
  async function scan(action='scan'){setBusy(true);setError('');try{await api('project-worker',jsonRequest('POST',{action}));await load();setInventoryRevision(n=>n+1);}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <div className="project-approvals">
    <InventoryMetrics inventory={inventory} loading={inventoryLoading} keys={['githubRepos','added','pending']}/>
    <section className="workspace-panel">
      <div className="panel-heading">
        <div><h2>GitHub imports</h2></div>
        <a href={local?'https://n8n.shivpatel.in/workflow/ShivProjectGemini01':'https://n8n.shivpatel.in/workflow/znWH2q245LqTt8kK'}
          target="_blank" rel="noopener noreferrer">Open n8n<ExternalLink size={16}/></a>
      </div>
      {worker?.image_generation_blocked&&<div className="connection-notice"><div>
        <strong>AI covers are waiting for Gemini quota</strong><p>Enable image generation in Gemini, then retry.</p>
        <button className="button secondary" disabled={busy||worker?.running} onClick={()=>scan('retry-covers')}>Retry AI covers</button>
      </div></div>}
      {local&&<p role="status" className="panel-footnote">{worker?.running?'Preparing drafts…':worker?.message||'Checking worker…'}
        {worker?.finished_at?' · '+dateLabel(worker.finished_at,true):''}</p>}
      <div className="approval-actions">
        {local&&<button className="button primary" onClick={()=>scan()} disabled={busy||worker?.running||!worker?.configured}>Check GitHub now<ArrowRight size={18}/></button>}
        <button className="button secondary" onClick={()=>{load();setInventoryRevision(n=>n+1);}} disabled={busy}><RefreshCw size={18}/>Refresh queue</button>
      </div>
    </section>
    {error&&<p role="alert" className="feedback error">{error}</p>}
    <section className="workspace-panel portfolio-pending">
      <h2>Pending to add to Projects</h2>
      <p className="panel-footnote">Owned public repositories. Forks, archived and disabled repositories are excluded from the pending list.</p>
      {inventoryLoading&&!inventory&&<p role="status">Loading GitHub repositories…</p>}
      {(inventoryError||inventory?.githubError)&&<p role="status">{inventoryError||inventory.githubError}</p>}
      {inventory&&!inventory.githubError&&!pending.length&&<p>No eligible GitHub repositories are pending.</p>}
      <ul>{pending.map(repo=>{
        const draft=draftByRepo.get(repo.repository.toLowerCase());
        return <li key={repo.repository}>
          <header><a href={repo.github_url} target="_blank" rel="noopener noreferrer">{repo.repository}</a>
            <span className="badge">{repo.draftStatus==='pending'?'Pending draft':repo.draftStatus==='rejected'?'Draft rejected':'No active draft'}</span></header>
          {repo.description&&<p>{repo.description}</p>}
          {draft&&<details><summary>Review draft</summary>{drawDraft(draft)}</details>}
        </li>;
      })}</ul>
    </section>
    {(!inventoryLoading||inventory)&&rows.some(row=>!pendingNames.has(row.repository.toLowerCase()))&&<section className="workspace-panel portfolio-pending">
      <h2>Other pending drafts</h2>
      {rows.filter(row=>!pendingNames.has(row.repository.toLowerCase())).map(drawDraft)}
    </section>}
    {loaded&&!rows.length&&<p className="panel-footnote">No drafts awaiting review.</p>}
  </div>;
}
