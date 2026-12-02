'use client';

import {useEffect,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {gamingSnapshot} from '../../../lib/gaming-studio.mjs';
import {stages} from '../../../lib/gaming-v71.mjs';
import {PublishingCalendar,ReelLibrary} from './gaming-publishing';
import './gaming-studio.css';

const tabs=['Overview','Execution','Reels','Logs'];
const labels={pause:'Pause job',resume:'Resume job',retry:'Retry failed stage',cancel:'Cancel job'};
const status=value=>value?.replaceAll('_',' ').toLowerCase()??'unavailable';
const date=value=>value?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value))+' IST':'Unavailable';
const gib=value=>(value/1024**3).toFixed(1)+' GiB';
const checkedTime=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',second:'2-digit',timeZone:'Asia/Kolkata'});
const activeStates=['RUNNING','CHECKPOINTED','RETRYING'];
const dayFormat=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'});

function matchesRun(job,terms) {
  const dates=[job.started,job.updated].filter(Boolean);
  const searchable=[job.video_id,job.execution_id,job.id,status(job.state),stages[job.stage],
    ...dates.flatMap(value=>[dayFormat.format(new Date(value)),date(value)])].join(' ').toLowerCase();
  return terms.every(term=>searchable.includes(term));
}

function CurrentExecution({job,empty,history,busy,onAction,onLogs,progress}) {
  const active=activeStates.includes(job?.state);
  return <section className="gaming-card" aria-labelledby="gaming-current-execution">
    <div className="gaming-row">
      <h2 id="gaming-current-execution">{job&&!active?'Latest execution':'Current execution'}</h2>
      {job&&<span className="gaming-pill">{status(job.state)}</span>}
    </div>
    {history}
    {job?<><div className="gaming-source">
      {/^[\w-]{11}$/.test(job.video_id)&&<img key={job.video_id} className="gaming-thumbnail"
        src={'https://i.ytimg.com/vi/'+job.video_id+'/mqdefault.jpg'} alt="" width={120} height={68} loading="lazy"
        onError={event=>{event.currentTarget.hidden=true;}}/>}
      <div><a href={'https://www.youtube.com/watch?v='+job.video_id} aria-label={'Open source video '+job.video_id}>{job.video_id}</a>
        {job.execution_id&&<p className="gaming-meta">Execution {job.execution_id}</p>}
      </div>
    </div>
    <div className="gaming-step gaming-current-step"><div>
      <span>{active?'Current step':'Last reported step'}</span>
      <strong>{stages[job.stage]??'Unavailable'}</strong>
    </div></div>
    {progress}
    {(job.metrics.segments_planned!=null||job.metrics.analysis_planned!=null)&&<dl className="gaming-v71-grid">
      {job.metrics.segments_planned!=null&&<div><dt>Transcription</dt><dd>{job.metrics.segments_complete??'—'} / {job.metrics.segments_planned} · {job.metrics.segments_failed??'—'} invalid</dd></div>}
      {job.metrics.analysis_planned!=null&&<div><dt>Local analysis</dt><dd>{job.metrics.analysis_complete??'—'} / {job.metrics.analysis_planned}</dd></div>}
    </dl>}
    <div className="gaming-v71-actions">
      {job.actions.map(action=><button type="button" key={action} disabled={busy} onClick={()=>onAction(action)}>{labels[action]}</button>)}
      <button type="button" onClick={onLogs}>View logs</button>
    </div>
    </>:<p>{empty}</p>}
  </section>;
}

function Progress({label,done,total,detail}) {
  if(!Number.isFinite(done)||!Number.isFinite(total)||total<=0||done<0||done>total)return null;
  return <div className="gaming-progress">
    <div className="gaming-row"><span>{label}</span><strong>{done} / {total} · {Math.round(done/total*100)}%</strong></div>
    <progress aria-label={label} value={done} max={total}/>
    {detail&&<p className="gaming-meta">{detail}</p>}
  </div>;
}

export default function FunnyReelsStudio({readOnly}) {
  const [tab,setTab]=useState('Overview'),[data,setData]=useState(null),[error,setError]=useState('');
  const [reload,setReload]=useState(0),[now,setNow]=useState(null),[selected,setSelected]=useState(null);
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[requestId,setRequestId]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [refreshing,setRefreshing]=useState(false),[publishing,setPublishing]=useState(null);
  const [reelCategory,setReelCategory]=useState('Draft');
  const [runSearch,setRunSearch]=useState('');
  const needsPublishing=tab==='Overview'||tab==='Reels';
  const jobs=data?.jobs??[];
  const currentJob=jobs.find(item=>item.state==='RUNNING')??jobs.find(item=>activeStates.includes(item.state))??jobs[0];
  const terms=runSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchingRuns=terms.length?jobs.filter(item=>matchesRun(item,terms)):jobs;
  const selectedRun=matchingRuns.find(item=>item.id===selected);
  const job=selectedRun??(terms.length?matchingRuns[0]:currentJob);
  const metrics=job?.metrics;
  const enabledStages=Object.values(job?.stages??{}).filter(value=>value!=='DISABLED');
  const resolvedStages=enabledStages.filter(value=>value==='COMPLETED'||value==='SKIPPED').length;
  useEffect(()=>{
    const controller=new AbortController();
    let statusPending=false;
    let publishingPending=false;
    async function refresh(){
      if(statusPending)return;
      statusPending=true;
      try{
        const result=await adminApi('funny-reels',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        if(!controller.signal.aborted){setData(result);setNow(Date.now());setError('');}
      }catch{
        if(!controller.signal.aborted)setError('Could not refresh Gaming Studio.');
      }finally{
        statusPending=false;
        if(!controller.signal.aborted)setRefreshing(false);
      }
    }
    async function refreshPublishing(){
      if(!needsPublishing||publishingPending)return;
      publishingPending=true;
      try{
        const snapshot=await adminApi('control-room',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        if(!controller.signal.aborted){
          const {clips,available}=gamingSnapshot(snapshot);
          setPublishing({clips,available});
        }
      }catch{
        if(!controller.signal.aborted)setPublishing(previous=>({clips:previous?.clips??[],available:false}));
      }finally{publishingPending=false;}
    }
    function poll(){refresh();refreshPublishing();}
    poll();
    const timer=setInterval(poll,5000);
    return ()=>{clearInterval(timer);controller.abort();};
  },[reload,needsPublishing]);
  async function send(input){
    setBusy(true);setMessage('');
    try{
      const result=await adminApi('funny-reels',jsonRequest('POST',input));
      openExecution(result.request_id);setReload(value=>value+1);
      if(!input.action){setUrl('');setRights(false);setRequestId(null);}
      setMessage(result.duplicate?'This video already has a job.':'The controller confirmed your request.');
    }catch(failure){
      setMessage(failure.message||'Request unavailable.');
      setReload(value=>value+1);
    }finally{setBusy(false);}
  }
  function openExecution(id){
    setRunSearch('');setSelected(id);setTab('Execution');
  }
  function submit(event){
    event.preventDefault();
    if(busy||readOnly)return;
    const id=requestId??crypto.randomUUID();
    setRequestId(id);
    send({request_id:id,youtube_url:url,rights_confirmed:rights});
  }
  return <div className={tab==='Overview'?'gaming-studio gaming-studio-overview':'gaming-studio'}>
    <div className="gaming-row gaming-status">
      <div><strong className="gaming-pill" data-online={data?.online===true}>{data?.online?'Worker feed current':'Worker feed unavailable'}</strong>
      {data?.updated&&<span>Feed updated {date(data.updated)}</span>}</div>
      <div><span className="gaming-meta">{refreshing?'Checking for updates…':now?'Checked '+checkedTime.format(new Date(now))+' IST':''}</span>
      <button type="button" disabled={refreshing} aria-busy={refreshing} onClick={()=>{setRefreshing(true);setReload(value=>value+1);}}>
        <RefreshCw size={16} aria-hidden="true"/>{refreshing?'Refreshing…':'Refresh status'}
      </button></div>
    </div>
    <nav className="gaming-tabs" aria-label="Gaming Studio views">{tabs.map(item=><button key={item}
      aria-pressed={tab===item} onClick={()=>setTab(item)}>{item}</button>)}</nav>
    {error&&<p className="gaming-alert" role="alert">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {tab==='Execution'&&<>
      <section className="gaming-card">
        <h2>Add a video</h2>
        <form className="gaming-intake-form" onSubmit={submit}>
          <label htmlFor="gaming-source">YouTube video or livestream URL</label>
          <input id="gaming-source" type="url" required maxLength={500} value={url} disabled={busy||readOnly}
            placeholder="https://www.youtube.com/watch?v=…" onChange={event=>{setUrl(event.target.value);setRequestId(null);}}/>
          <label className="gaming-intake-rights"><input type="checkbox" required checked={rights} disabled={busy||readOnly}
            onChange={event=>setRights(event.target.checked)}/> I have permission to process this video.</label>
          <button disabled={busy||readOnly||!rights||!url.trim()}>{busy?'Submitting…':'Start Processing'}</button>
        </form>
        <details><summary>Processing settings</summary><p>Local AI · 45–60 sec · 1080 × 1920 · 60 FPS · 70:30 · NVENC · 80/100 minimum · private</p></details>
      </section>
    <CurrentExecution job={job} empty={!data?'Loading jobs…':terms.length?'No runs match your search.':'No V7.1 video jobs yet.'}
      busy={busy||readOnly} onAction={action=>send({action,request_id:job.id})} onLogs={()=>setTab('Logs')}
      progress={<Progress label="Stages resolved" done={resolvedStages} total={enabledStages.length} detail="Completed and skipped stages · disabled stages excluded"/>}
      history={<div>
      <h3 className="gaming-history-heading">Run history</h3>
      <div className="gaming-history">
        <label>Search runs <input type="search" placeholder="Video, date, or execution ID"
          value={runSearch} onChange={event=>setRunSearch(event.target.value)}/></label>
        <label>Execution <select value={(terms.length?job:selectedRun)?.id??''}
          disabled={!matchingRuns.length} onChange={event=>setSelected(event.target.value)}>
          {!terms.length&&<option value="">Current or latest run</option>}
          {terms.length>0&&!matchingRuns.length&&<option value="">No matching runs</option>}
          {matchingRuns.map(item=><option key={item.id} value={item.id}>
            {[item.video_id,item.execution_id?'#'+item.execution_id:null,item.started?date(item.started):null,status(item.state)].filter(Boolean).join(' · ')}
          </option>)}
        </select></label>
      </div>
    </div>}/>
    </>}
    {tab==='Overview'&&<>
      <section className="gaming-card gaming-overview-stats"><h2>Overview</h2><dl className="gaming-v71-grid">
        {Object.entries({active:'Active jobs',completed:'Completed jobs',held:'Failed or held',highlights:'Highlights',rendered:'Rendered',approved:'Quality approved'})
          .map(([key,label])=><div key={key}><dt>{label}</dt><dd>{data?.counts[key]??'Unavailable'}</dd></div>)}
        <div><dt>Instagram delivery</dt><dd>Disabled</dd></div><div><dt>YouTube delivery</dt><dd>Disabled</dd></div>
      </dl></section>
      <PublishingCalendar clips={publishing?.clips??[]} available={publishing?.available}/>
      <section className="gaming-card gaming-system-health"><h2>System health</h2><dl className="gaming-v71-grid">
        <div><dt>Worker telemetry</dt><dd>{data?.online?'Current':'Unavailable'}</dd></div>
        <div><dt>n8n telemetry</dt><dd>{data?.health.n8n?'Current':'Unavailable'}</dd></div>
        <div><dt>Docker</dt><dd>{data?.health.docker?'Containers reported':'Unavailable'}</dd></div>
        <div><dt>Worker disk available</dt><dd>{data?.health.disk!=null?gib(data.health.disk):'Unavailable'}</dd></div>
        <div><dt>GPU utilization</dt><dd>{data?.health.gpu_percent!=null?data.health.gpu_percent+'%':'Unavailable'}</dd></div>
        <div><dt>GPU memory</dt><dd>{data?.health.gpu_used_mib!=null?`${data.health.gpu_used_mib} / ${data.health.gpu_total_mib} MiB`:'Unavailable'}</dd></div>
        <div><dt>RAM in use</dt><dd>{data?.health.ram_used!=null?`${gib(data.health.ram_used)} / ${gib(data.health.ram_total)}`:'Unavailable'}</dd></div>
      </dl></section>
    </>}
    {tab==='Execution'&&job&&<>
    <section className="gaming-card">
      <h2>Processing pipeline</h2>
      <ol className="gaming-v71-steps" role="list">{Object.entries(stages).map(([key,label],index)=><li key={key} aria-current={job.stage===key?'step':undefined}>
        <span className="gaming-stage-number" aria-hidden="true">{String(index+1).padStart(2,'0')}</span>
        <span className="gaming-stage-label">{label}</span><strong>{status(job.stages[key])}</strong>
        {key==='transcription'&&<Progress label="Transcription segments" done={metrics.segments_complete} total={metrics.segments_planned}/>}
        {key==='analysis'&&<Progress label="Local analysis segments" done={metrics.analysis_complete} total={metrics.analysis_planned}/>}
        {key==='download'&&metrics.downloaded_this_run!=null&&<small>{metrics.downloaded_this_run.toLocaleString()} bytes this run</small>}
        {key===job.stage&&['RUNNING','HOLD','FAILED'].includes(job.stages[key])&&
          !(key==='transcription'&&metrics.segments_planned>0&&metrics.segments_complete!=null)&&
          !(key==='analysis'&&metrics.analysis_planned>0&&metrics.analysis_complete!=null)&&
          !(key==='download'&&metrics.downloaded_this_run!=null)&&<small>Progress unavailable</small>}
      </li>)}</ol>
    </section>
    <section className="gaming-card">
      <h2>Execution details</h2>
      {job.reason&&<p className="gaming-alert"><strong>{job.code} </strong>{job.reason}</p>}
      <dl className="gaming-v71-grid">
        <div><dt>Source</dt><dd><a href={'https://www.youtube.com/watch?v='+job.video_id}>{job.video_id}</a></dd></div>
        <div><dt>Current stage</dt><dd>{stages[job.stage]}</dd></div>
        {job.execution_id&&<div><dt>Master Controller</dt><dd><a href={'https://n8n.shivpatel.in/workflow/wHd3TZVO26QOU5I9/executions/'+job.execution_id}>Execution {job.execution_id}</a></dd></div>}
        <div><dt>Last worker update</dt><dd>{date(job.updated)}</dd></div>
        {job.started&&<div><dt>Started</dt><dd>{date(job.started)}</dd></div>}
        {job.started&&now&&<div><dt>Elapsed</dt><dd>{Math.max(0,Math.floor(((job.state==='RUNNING'?now:Date.parse(job.updated))-Date.parse(job.started))/1000))} sec</dd></div>}
        {job.duration_ms!=null&&<div><dt>Source duration</dt><dd>{Math.round(job.duration_ms/1000)} sec</dd></div>}
        {metrics.downloaded_this_run!=null&&<div><dt>Downloaded this run</dt><dd>{metrics.downloaded_this_run.toLocaleString()} bytes</dd></div>}
        {metrics.segments_reused!=null&&<div><dt>Transcription reused</dt><dd>{metrics.segments_reused} checkpoints</dd></div>}
        {job.attempts!=null&&<div><dt>Retries</dt><dd>{job.attempts}</dd></div>}
      </dl>
    </section></>}
    {tab==='Reels'&&<ReelLibrary clips={publishing?.clips??[]} available={publishing?.available} category={reelCategory} onChange={setReelCategory}/>}
    {tab==='Logs'&&<section className="gaming-card"><h2>Worker reports</h2>
      {jobs.filter(item=>item.updated).map(item=><details key={item.id}><summary>{item.video_id} · {status(item.state)} · {date(item.updated)}</summary>
        <p>{stages[item.stage]}{item.code?' · '+item.code:''}</p>{item.reason&&<p>{item.reason}</p>}
        <p>Job ID {item.id}</p>{item.execution_id&&<p><a href={'https://n8n.shivpatel.in/workflow/wHd3TZVO26QOU5I9/executions/'+item.execution_id}>Open execution {item.execution_id}</a></p>}
      </details>)}{!jobs.some(item=>item.updated)&&<p>No verified worker reports yet.</p>}
    </section>}
  </div>;
}
