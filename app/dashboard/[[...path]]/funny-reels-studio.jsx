'use client';

import {useEffect,useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {stages} from '../../../lib/gaming-v71.mjs';
import './gaming-studio.css';

const tabs=['Overview','Execution','Reels','Logs'];
const labels={pause:'Pause job',resume:'Resume job',retry:'Retry failed stage',cancel:'Cancel job'};
const status=value=>value?.replaceAll('_',' ').toLowerCase()??'unavailable';
const date=value=>value?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value))+' IST':'Unavailable';
const gib=value=>(value/1024**3).toFixed(1)+' GiB';

export default function FunnyReelsStudio({readOnly}) {
  const [tab,setTab]=useState('Overview'),[data,setData]=useState(null),[error,setError]=useState('');
  const [reload,setReload]=useState(0),[now,setNow]=useState(null),[selected,setSelected]=useState(null);
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[requestId,setRequestId]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const jobs=data?.jobs??[];
  const job=jobs.find(item=>item.id===selected)??jobs.find(item=>item.state==='RUNNING')??jobs[0];
  const metrics=job?.metrics;
  useEffect(()=>{
    const controller=new AbortController();
    let timer;
    const refresh=async()=>{
      try{
        const result=await adminApi('funny-reels',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        if(!controller.signal.aborted){setData(result);setNow(Date.now());setError('');}
      }catch{
        if(!controller.signal.aborted)setError('Could not refresh Gaming Studio.');
      }finally{
        if(!controller.signal.aborted)timer=setTimeout(refresh,document.hidden?30000:10000);
      }
    };
    refresh();
    return ()=>{clearTimeout(timer);controller.abort();};
  },[reload]);
  async function send(input){
    setBusy(true);setMessage('');
    try{
      const result=await adminApi('funny-reels',jsonRequest('POST',input));
      setSelected(result.request_id);setReload(value=>value+1);setTab('Execution');
      if(!input.action){setUrl('');setRights(false);setRequestId(null);}
      setMessage(result.duplicate?'This video already has a job.':'The controller confirmed your request.');
    }catch(failure){
      setMessage(failure.message||'Request unavailable.');
      setReload(value=>value+1);
    }finally{setBusy(false);}
  }
  function submit(event){
    event.preventDefault();
    if(busy||readOnly)return;
    const id=requestId??crypto.randomUUID();
    setRequestId(id);
    send({request_id:id,youtube_url:url,rights_confirmed:rights});
  }
  return <div className="gaming-studio">
    <div className="gaming-row gaming-status">
      <div><strong className="gaming-pill" data-online={data?.online===true}>{data?.online?'Worker feed current':'Worker feed unavailable'}</strong>
      {data?.updated&&<span>{date(data.updated)}</span>}</div>
      <button onClick={()=>setReload(value=>value+1)}>Refresh status</button>
    </div>
    <nav className="gaming-tabs" aria-label="Gaming Studio views">{tabs.map(item=><button key={item}
      aria-pressed={tab===item} onClick={()=>setTab(item)}>{item}</button>)}</nav>
    {error&&<p className="gaming-alert" role="alert">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {tab==='Overview'&&<>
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
      <section className="gaming-card"><h2>Overview</h2><dl className="gaming-v71-grid">
        {Object.entries({active:'Active jobs',completed:'Completed jobs',held:'Failed or held',highlights:'Highlights',rendered:'Rendered',approved:'Quality approved'})
          .map(([key,label])=><div key={key}><dt>{label}</dt><dd>{data?.counts[key]??'Unavailable'}</dd></div>)}
        <div><dt>Instagram delivery</dt><dd>Disabled</dd></div><div><dt>YouTube delivery</dt><dd>Disabled</dd></div>
      </dl></section>
      <section className="gaming-card"><h2>System health</h2><dl className="gaming-v71-grid">
        <div><dt>Worker telemetry</dt><dd>{data?.online?'Current':'Unavailable'}</dd></div>
        <div><dt>n8n telemetry</dt><dd>{data?.health.n8n?'Current':'Unavailable'}</dd></div>
        <div><dt>Docker</dt><dd>{data?.health.docker?'Containers reported':'Unavailable'}</dd></div>
        <div><dt>Worker disk available</dt><dd>{data?.health.disk!=null?gib(data.health.disk):'Unavailable'}</dd></div>
        <div><dt>GPU utilization</dt><dd>{data?.health.gpu_percent!=null?data.health.gpu_percent+'%':'Unavailable'}</dd></div>
        <div><dt>GPU memory</dt><dd>{data?.health.gpu_used_mib!=null?`${data.health.gpu_used_mib} / ${data.health.gpu_total_mib} MiB`:'Unavailable'}</dd></div>
        <div><dt>RAM in use</dt><dd>{data?.health.ram_used!=null?`${gib(data.health.ram_used)} / ${gib(data.health.ram_total)}`:'Unavailable'}</dd></div>
      </dl></section>
    </>}
    {tab==='Execution'&&<section className="gaming-card">
      <h2>Execution</h2>
      {job?<><div className="gaming-row">
        <label>Source job <select value={job.id} onChange={event=>setSelected(event.target.value)}>
          {jobs.map(item=><option key={item.id} value={item.id}>{item.video_id} · {status(item.state)}</option>)}
        </select></label>
        <strong className="gaming-pill">{status(job.state)}</strong>
      </div>
      <ol className="gaming-v71-steps">{Object.entries(stages).map(([key,label])=><li key={key} aria-current={job.stage===key?'step':undefined}>
        <span>{label}</span><strong>{status(job.stages[key])}</strong>
      </li>)}</ol>
      {job.reason&&<p className="gaming-alert"><strong>{job.code} </strong>{job.reason}</p>}
      <dl className="gaming-v71-grid">
        <div><dt>Source</dt><dd><a href={'https://www.youtube.com/watch?v='+job.video_id}>{job.video_id}</a></dd></div>
        <div><dt>Current stage</dt><dd>{stages[job.stage]}</dd></div>
        {job.execution_id&&<div><dt>Master Controller</dt><dd><a href={'https://n8n.shivpatel.in/workflow/wHd3TZVO26QOU5I9/executions/'+job.execution_id}>Execution {job.execution_id}</a></dd></div>}
        <div><dt>Last worker update</dt><dd>{date(job.updated)}</dd></div>
        {job.started&&<div><dt>Started</dt><dd>{date(job.started)}</dd></div>}
        {job.started&&now&&<div><dt>Elapsed</dt><dd>{Math.max(0,Math.floor(((job.state==='RUNNING'?now:Date.parse(job.updated))-Date.parse(job.started))/1000))} sec</dd></div>}
        {job.duration_ms!=null&&<div><dt>Source duration</dt><dd>{Math.round(job.duration_ms/1000)} sec</dd></div>}
        {metrics.segments_planned!=null&&<div><dt>Transcription</dt><dd>{metrics.segments_complete} / {metrics.segments_planned} · {metrics.segments_failed??'—'} invalid</dd></div>}
        {metrics.analysis_planned!=null&&<div><dt>Local analysis</dt><dd>{metrics.analysis_complete} / {metrics.analysis_planned}</dd></div>}
        {metrics.downloaded_this_run!=null&&<div><dt>Downloaded this run</dt><dd>{metrics.downloaded_this_run.toLocaleString()} bytes</dd></div>}
        {metrics.segments_reused!=null&&<div><dt>Transcription reused</dt><dd>{metrics.segments_reused} checkpoints</dd></div>}
        {job.attempts!=null&&<div><dt>Retries</dt><dd>{job.attempts}</dd></div>}
      </dl>
      <div className="gaming-v71-actions">{job.actions.map(action=><button key={action} disabled={busy||readOnly}
        onClick={()=>send({action,request_id:job.id})}>{labels[action]}</button>)}</div>
      </>:<p>{data?'No V7.1 video jobs yet.':'Loading jobs…'}</p>}
    </section>}
    {tab==='Reels'&&<section className="gaming-card"><h2>Reels</h2>
      <p>{data?.counts.rendered===0?'The worker reports zero rendered reels.':'No verified reel assets were reported to this workspace.'}</p>
      <p>Instagram and YouTube delivery disabled</p></section>}
    {tab==='Logs'&&<section className="gaming-card"><h2>Worker reports</h2>
      {jobs.filter(item=>item.updated).map(item=><details key={item.id}><summary>{item.video_id} · {status(item.state)} · {date(item.updated)}</summary>
        <p>{stages[item.stage]}{item.code?' · '+item.code:''}</p>{item.reason&&<p>{item.reason}</p>}
        <p>Job ID {item.id}</p>{item.execution_id&&<p><a href={'https://n8n.shivpatel.in/workflow/wHd3TZVO26QOU5I9/executions/'+item.execution_id}>Open execution {item.execution_id}</a></p>}
      </details>)}{!jobs.some(item=>item.updated)&&<p>No verified worker reports yet.</p>}
    </section>}
  </div>;
}
