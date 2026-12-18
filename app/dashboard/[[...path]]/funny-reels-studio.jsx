'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {RefreshCw,Settings} from 'lucide-react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {gamingSnapshot} from '../../../lib/gaming-studio.mjs';
import FramingReview from './gaming-framing-review';
import {CalibrationReview} from './gaming-calibration';
import {captionModes} from '../../../lib/gaming-caption-mode.mjs';
import {date,observeActivity,StudioSubnav,QueueStats,CurrentJob,QueuePanel,LiveExecution,RunHistory,SystemLogs} from './gaming-execution';
import {queueView} from './gaming-queue.mjs';
import {PublishingCalendar,ReelLibrary} from './gaming-publishing';
import GamingStudioV2 from './gaming-studio-v2';
import GamingV7Dashboard from './gaming-v7-dashboard';
import './gaming-studio.css';

const studioTabs=['Overview','Reels'];
const v7Tabs=['Execution','Framing review','Logs'];
const checkedTime=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',second:'2-digit',timeZone:'Asia/Kolkata'});
const executionTabs=['Job Queue','Live Execution'];
const logTabs=['Run History','System Logs'];
const workerRefreshInterval=5000;
export default function FunnyReelsStudio({readOnly,intakeReadOnly=readOnly,v7=false,showLive=false}) {
  const tabs=v7?v7Tabs:studioTabs;
  const [tab,setTab]=useState(tabs[0]),[data,setData]=useState(null),[error,setError]=useState('');
  const [reload,setReload]=useState(0),[now,setNow]=useState(null),[selected,setSelected]=useState(null);
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[requestId,setRequestId]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [refreshing,setRefreshing]=useState(false),[publishing,setPublishing]=useState(null);
  const [reelCategory,setReelCategory]=useState('Draft');
  const [captionMode,setCaptionMode]=useState('automatic');
  const [executionTab,setExecutionTab]=useState(showLive?executionTabs[1]:executionTabs[0]),[logTab,setLogTab]=useState(logTabs[0]);
  const [activity,setActivity]=useState([]);
  const [liveSelection,setLiveSelection]=useState(null);
  const statusRequest=useRef(null);
  const liveExecution=tab==='Execution'&&executionTab==='Live Execution';
  const jobs=data?.jobs??[];
  const online=data?.online===true&&!error;
  const {unresolved,upcoming,kpis,startAvailable}=queueView(jobs,online);
  const current=unresolved[0];
  const live=unresolved.find(job=>job.id===liveSelection)??current;
  const controlsDisabled=busy||intakeReadOnly;
  const act=(id,action)=>send({action,request_id:id});
  const refreshWorker=useCallback(async (manual=false)=>{
    if(manual)setRefreshing(true);
    if(statusRequest.current)return;
    const controller=new AbortController();
    statusRequest.current=controller;
    try{
      const result=await adminApi('funny-reels',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
      if(controller.signal.aborted)return;
      setData(result);
      setActivity(previous=>observeActivity(previous,result.jobs));
      setNow(Date.now());
      setError('');
    }catch{
      if(!controller.signal.aborted)setError('Could not refresh Gaming Studio.');
    }finally{
      if(statusRequest.current===controller){
        statusRequest.current=null;
        setRefreshing(false);
      }
    }
  },[]);
  useEffect(()=>()=>{
    statusRequest.current?.abort();
    statusRequest.current=null;
  },[]);
  useEffect(()=>{
    if(!liveExecution)return;
    void refreshWorker();
    const timer=setInterval(refreshWorker,workerRefreshInterval);
    return ()=>clearInterval(timer);
  },[liveExecution,refreshWorker]);
  useEffect(()=>{
    if(reload===0)return;
    const controller=new AbortController();
    async function refreshPublishing(){
      try{
        const snapshot=await adminApi('control-room',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        if(!controller.signal.aborted){
          const {clips,available}=gamingSnapshot(snapshot);
          setPublishing({clips,available});
        }
      }catch{
        if(!controller.signal.aborted)setPublishing(previous=>({clips:previous?.clips??[],available:false}));
      }
    }
    void refreshPublishing();
    return ()=>controller.abort();
  },[reload]);
  async function send(input){
    setBusy(true);setMessage('');
    try{
      const result=await adminApi('funny-reels',jsonRequest('POST',input));
      if(!input.action){setUrl('');setRights(false);setRequestId(null);}
      setMessage((result.duplicate?'This video already has a job.':'Request confirmed.')+(liveExecution?'':' Click Refresh status to see current progress.'));
    }catch(failure){
      setMessage(failure.message||'Request unavailable.');
    }finally{setBusy(false);}
  }
  function submit(event){
    event.preventDefault();
    if(controlsDisabled)return;
    const id=requestId??crypto.randomUUID();
    setRequestId(id);
    send({request_id:id,youtube_url:url,rights_confirmed:rights,caption_mode:captionMode});
  }
  return <div className={tab==='Overview'?'gaming-studio gaming-studio-overview':'gaming-studio'}>
    <div className="gaming-row gaming-status">
      <div><strong className="gaming-pill" data-online={online}>{error?'Worker feed unavailable':!data?'Status not loaded':online?'Worker feed current':'Worker feed unavailable'}</strong>
      {data?.updated&&<span>Feed updated {date(data.updated)}</span>}</div>
      <div><span className="gaming-meta">{refreshing?'Checking for updates…':now?'Checked '+checkedTime.format(new Date(now))+' IST':liveExecution?'Loading worker status…':'Click Refresh status to load data.'}</span>
      {liveExecution&&<span className="gaming-meta">Auto-refresh every 5 sec</span>}
      <button type="button" disabled={refreshing} aria-busy={refreshing} onClick={()=>{void refreshWorker(true);setReload(value=>value+1);}}>
        <RefreshCw size={16} aria-hidden="true"/>{refreshing?'Refreshing…':'Refresh status'}
      </button></div>
    </div>
    <nav className="gaming-tabs" aria-label="Gaming Studio views">{tabs.map(item=><button key={item}
      aria-pressed={tab===item} onClick={()=>{setMessage('');setTab(item);}}>{item}</button>)}</nav>
    {error&&<p className="gaming-alert" role="alert">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {tab==='Execution'&&<GamingV7Dashboard/>}
    {tab==='Execution'&&<StudioSubnav label="Execution views" items={executionTabs} value={executionTab} onChange={item=>{setMessage('');setExecutionTab(item);}}/>}
    {tab==='Execution'&&executionTab==='Job Queue'&&<>
      <QueueStats kpis={kpis} online={online}/>
      <section className="gaming-card gaming-compact gaming-add-video">
        <h2>Add a video</h2>
        <form className="gaming-intake-form gaming-queue-intake" onSubmit={submit}>
          <label htmlFor="gaming-source">YouTube video or livestream URL</label>
          <div className="gaming-intake-controls">
          <input id="gaming-source" type="url" required maxLength={500} value={url} disabled={controlsDisabled}
            placeholder="https://www.youtube.com/watch?v=…" onChange={event=>{setUrl(event.target.value);setRequestId(null);}}/>
          <button disabled={controlsDisabled||!rights||!url.trim()}>{busy?'Submitting…':startAvailable?'Start Processing':'Add to Queue'}</button>
          <button type="button" className="gaming-settings-button" popoverTarget="gaming-processing-settings"
            aria-label="Processing settings" title="Processing settings"><Settings size={16} aria-hidden="true"/></button>
          </div>
          <label className="gaming-intake-rights"><input type="checkbox" required checked={rights} disabled={controlsDisabled}
            onChange={event=>setRights(event.target.checked)}/> I have permission to process this video.</label>
        </form>
        <div id="gaming-processing-settings" className="gaming-settings-popover" popover="auto">
          <h3>Processing settings</h3><p>Local AI · 45–60 sec · 1080 × 1920 · 60 FPS · 70:30 · NVENC · 80/100 minimum · private</p>
          <label>Caption Mode <select value={captionMode} disabled={controlsDisabled} onChange={event=>{setCaptionMode(event.target.value);setRequestId(null);}}>
            {Object.entries(captionModes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="button" popoverTarget="gaming-processing-settings" popoverTargetAction="hide">Done</button>
        </div>
      </section>
      <CurrentJob job={current} loaded={Boolean(data)} online={online} startAvailable={startAvailable}
        onLive={id=>{setLiveSelection(id);setMessage('');setExecutionTab(executionTabs[1]);}}/>
      <QueuePanel upcoming={upcoming} loaded={Boolean(data)} online={online} disabled={controlsDisabled} onAction={act}/>
    </>}
    {liveExecution&&<LiveExecution job={live} unresolved={unresolved} onSelect={setLiveSelection} loaded={Boolean(data)} online={online} now={now}
      events={activity} disabled={controlsDisabled} onAction={act} onHistory={()=>{setLogTab(logTabs[0]);setSelected(jobs[0]?.id??null);setTab('Logs');}}/>}
    {tab==='Overview'&&<>
      <section className="gaming-card gaming-overview-stats">
        <div className="gaming-row">
          <h2>Overview</h2>
          <div className="gaming-overview-links">
            <Link className="button primary" href="/dashboard/gaming-v7">Add a video</Link>
            <Link className="button secondary" href="/dashboard/gaming-v7/live">Live execution</Link>
          </div>
        </div><dl className="gaming-v71-grid">
        {Object.entries({active:'Active jobs',completed:'Completed jobs',held:'Failed or held',highlights:'Highlights',rendered:'Rendered',approved:'Quality approved'})
          .map(([key,label])=><div key={key}><dt>{label}</dt><dd>{data?.counts[key]??'Unavailable'}</dd></div>)}
        <div><dt>Instagram delivery</dt><dd>Disabled</dd></div><div><dt>YouTube delivery</dt><dd>Disabled</dd></div>
      </dl></section>
      <PublishingCalendar clips={publishing?.clips??[]} available={publishing?.available}/>
      <GamingStudioV2 readOnly={readOnly}/>
    </>}
    {tab==='Reels'&&<details><summary>One-time AI calibration review</summary><CalibrationReview readOnly={readOnly}/></details>}
    {tab==='Reels'&&<ReelLibrary clips={[...jobs.flatMap(job=>job.private_reels??[]),...(publishing?.clips??[])]} available={publishing?.available} category={reelCategory} onChange={setReelCategory}/>}
    {tab==='Framing review'&&<FramingReview readOnly={readOnly}/>}
    {tab==='Logs'&&<StudioSubnav label="Log views" items={logTabs} value={logTab} onChange={setLogTab}/>}
    {tab==='Logs'&&logTab==='Run History'&&<RunHistory jobs={jobs} selected={selected} onSelect={setSelected} now={now} events={activity}
      disabled={controlsDisabled} onAction={act}/>}
    {tab==='Logs'&&logTab==='System Logs'&&<SystemLogs events={activity}/>}
  </div>;
}
