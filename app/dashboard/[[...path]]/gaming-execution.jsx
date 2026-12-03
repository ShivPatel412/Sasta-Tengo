import {useEffect,useRef,useState} from 'react';
import {Inbox} from './dashboard-icons';
import {stages} from '../../../lib/gaming-v71.mjs';
import {captionModes} from '../../../lib/gaming-caption-mode.mjs';
import {stageCount} from './gaming-queue.mjs';

const timeZone='Asia/Kolkata';
const dateTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone});
const day=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone});
export const date=value=>value?dateTime.format(new Date(value))+' IST':'Unavailable';
const status=value=>value?.replaceAll('_',' ').toLowerCase()??'unavailable';
const title=job=>job.title||'Title unavailable';
function duration(ms) {
  if(!Number.isFinite(ms)||ms<0)return '—';
  const seconds=Math.floor(ms/1000);
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
}
const actions={pause:'Pause job',resume:'Resume job',retry:'Retry failed stage',cancel:'Cancel job'};
const executionUrl='https://n8n.shivpatel.in/workflow/wHd3TZVO26QOU5I9/executions/';
const matches=(query,...values)=>query.trim().toLowerCase().split(/\s+/).every(term=>values.join(' ').toLowerCase().includes(term));
const warningStates=['HOLD','PAUSED','RETRYING','REJECTED'];
const technicalSeverity=job=>job.state==='FAILED'?'Error':job.code||warningStates.includes(job.state)?'Warning':'Info';

export function observeActivity(previous,jobs) {
  const newest=new Map();
  for(const event of previous) if(!newest.has(event.id)) newest.set(event.id,event);
  const changes=jobs.filter(job=>job.updated&&['state','stage','code','reason','execution_id'].some(key=>newest.get(job.id)?.[key]!==job[key]));
  if(!changes.length)return previous;
  return [...changes.map(job=>({
    id:job.id,video_id:job.video_id,title:job.title,execution_id:job.execution_id,
    updated:job.updated,state:job.state,stage:job.stage,code:job.code,reason:job.reason,severity:technicalSeverity(job)
  })),...previous].sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated)).slice(0,120);
}

export function StudioSubnav({label,items,value,onChange}) {
  return <nav className="gaming-subnav" aria-label={label}>{items.map(item=>
    <button type="button" key={item} aria-pressed={item===value} onClick={()=>onChange(item)}>{item}</button>)}</nav>;
}

function Thumbnail({job}) {
  if(!/^[\w-]{11}$/.test(job.video_id))return null;
  return <img key={job.video_id} className="gaming-thumbnail" src={'https://i.ytimg.com/vi/'+job.video_id+'/mqdefault.jpg'}
    width={120} height={68} alt="" loading="lazy" onError={event=>{event.currentTarget.hidden=true;}}/>;
}

function RunLink({job}) {
  return job.execution_id?<a href={executionUrl+job.execution_id}>Execution {job.execution_id}</a>:'—';
}

function JobActions({job,disabled,onAction}) {
  if(!job.actions.length)return null;
  return <div className="gaming-v71-actions">{job.actions.map(action=>
    <button type="button" key={action} disabled={disabled} onClick={()=>onAction(job.id,action)}>{actions[action]}</button>)}</div>;
}

export function QueueStats({kpis,online}) {
  return <dl className="gaming-queue-stats" aria-label="Queue totals">{kpis.map(([label,count])=>
    <div key={label}><dt>{label}</dt><dd>{online?count:'—'}</dd></div>)}</dl>;
}

export function CurrentJob({job,online,startAvailable,loaded,onLive}) {
  const summary=!loaded?'Loading job status…':!online?'Worker status unavailable':
    startAvailable?'Worker idle':job?'Execution unresolved':'Waiting for the next job';
  return <section className="gaming-card gaming-compact">
    <div className="gaming-row"><h2>Current Job</h2>
      {(!job||!online||startAvailable)&&<span className="gaming-meta">{summary}</span>}</div>
    {job&&<div className="gaming-current-job">
      <SourceHeader job={job}/>
      <div className="gaming-current-progress">
        <span className="gaming-meta">Current stage</span><strong>{stages[job.stage]}</strong>
        <OverallProgress job={job}/>
      </div>
      <button type="button" className="gaming-view-execution" onClick={()=>onLive(job.id)}>View Execution</button>
    </div>}
  </section>;
}

export function QueuePanel({upcoming,loaded,online,disabled,onAction}) {
  return <section className="gaming-card gaming-compact"><h2>Upcoming jobs</h2>
    {upcoming.length?<div className="gaming-table-scroll" tabIndex={0} role="region" aria-label="Upcoming job table">
      <table className="gaming-data-table"><thead><tr>
        {['Position','Video','Source ID','Duration','Status','Actions'].map(label=><th scope="col" key={label}>{label}</th>)}
      </tr></thead><tbody>{upcoming.map(({job,position})=><tr key={job.id}>
        <td>{online?(position??'—'):'—'}</td>
        <td><div className="gaming-table-source"><Thumbnail job={job}/><span>{title(job)}</span></div></td>
        <td>{job.video_id}</td><td>{duration(job.duration_ms)}</td><td>{status(job.state)}</td>
        <td><JobActions job={job} disabled={disabled} onAction={onAction}/></td>
      </tr>)}</tbody></table>
    </div>:<div className="gaming-queue-empty"><span aria-hidden="true"><Inbox size={24}/></span>
      <p>{!loaded?'Loading queue…':online?'No upcoming jobs':'Queue status unavailable'}</p></div>}
  </section>;
}

function OverallProgress({job}) {
  const {done,total}=stageCount(job);
  if(!total)return <span className="gaming-meta">Overall progress unavailable</span>;
  return <div className="gaming-overall-progress"><span className="gaming-meta">{done} / {total} stages resolved · {Math.round(done/total*100)}%</span>
    <progress aria-label="Overall stage progress" value={done} max={total}/></div>;
}

function StageProgress({job}) {
  const m=job.metrics;
  const transcription=job.stage==='transcription';
  const analysis=job.stage==='analysis';
  const quality=job.stage==='quality';
  const total=transcription?m.segments_planned:analysis?m.analysis_planned:quality?m.quality_visual_batches_planned:null;
  const done=transcription?m.segments_complete:analysis?m.analysis_complete:quality?m.quality_visual_batches_completed:null;
  const measured=Number.isFinite(done)&&Number.isFinite(total)&&total>0&&done>=0&&done<=total;
  return <div className="gaming-live-progress">
    <div className="gaming-row"><div><span className="gaming-meta">Current stage</span><h3>{stages[job.stage]}</h3></div>
      {measured&&!quality&&<strong className="gaming-live-percent">{Math.round(done/total*100)}%</strong>}</div>
    {measured?<><progress aria-label={quality?'Visual QA sampling progress':stages[job.stage]+' progress'} value={done} max={total}/>
      <div className="gaming-row gaming-meta"><span>{done} / {total} {quality?'visual QA batches assessed':'segments completed'}</span><span>{total-done} remaining</span></div></>
      :job.stages[job.stage]==='RUNNING'?<><progress aria-label={stages[job.stage]+' in progress'}/>
        <p className="gaming-meta">In progress · percentage unavailable</p></>
      :<p className="gaming-meta">Stage progress unavailable</p>}
  </div>;
}

function Pipeline({job}) {
  const row=useRef(null);
  const active=useRef(null);
  useEffect(()=>{
    const scroll=row.current, step=active.current;
    if(!scroll||!step)return;
    const viewport=scroll.getBoundingClientRect(), bounds=step.getBoundingClientRect();
    if(bounds.left<viewport.left||bounds.right>viewport.right){
      scroll.scrollLeft+=bounds.left-viewport.left-(scroll.clientWidth-bounds.width)/2;
    }
  },[job.id,job.stage]);
  return <div ref={row} className="gaming-pipeline-scroll" tabIndex={0} role="region" aria-label="17-stage processing pipeline">
    <ol className="gaming-pipeline-line" role="list">{Object.entries(stages).map(([key,name],index)=>
      <li key={key} ref={job.stage===key?active:null} aria-current={job.stage===key?'step':undefined}>
        <span className="gaming-meta">{index+1}</span><span>{name}</span><strong>{status(job.stages[key])}</strong>
      </li>)}</ol>
  </div>;
}

function RunDetails({job,now,live=false}) {
  const end=live&&job.state==='RUNNING'?now:Date.parse(job.updated);
  const elapsed=end-Date.parse(job.started);
  return <dl className="gaming-v71-grid">
    <div><dt>Source duration</dt><dd>{duration(job.duration_ms)}</dd></div>
    <div><dt>Started</dt><dd>{date(job.started)}</dd></div>
    <div><dt>Elapsed</dt><dd>{Number.isFinite(elapsed)&&elapsed>=0?duration(elapsed):'—'}</dd></div>
    <div><dt>Caption Mode</dt><dd>{job.caption_mode==='none'?'No captions':job.caption_mode==='full'?'Full captions':job.caption_mode==='selective'?'Selective captions':'Not selected'}</dd></div>
    <div><dt>Requested caption mode</dt><dd>{captionModes[job.caption_preference]??'Not reported'}</dd></div>
    {job.caption_fallback_reason&&<div><dt>Caption fallback</dt><dd>{status(job.caption_fallback_reason)}</dd></div>}
    <div><dt>Manual retries</dt><dd>{job.attempts??'—'}</dd></div>
    <div><dt>Automatic recovery</dt><dd>{job.recovery_attempts??0} / 3</dd></div>
    {job.audio_repair_status&&<div><dt>Audio repair</dt><dd>{job.audio_repair_attempts??0} / 3 · {status(job.audio_repair_status)}</dd></div>}
    {!!job.audio_blockers?.length&&<div><dt>Audio evidence blockers</dt><dd>{job.audio_blockers.map(status).join(', ')}</dd></div>}
    <div><dt>Last worker update</dt><dd>{date(job.updated)}</dd></div>
    {!live&&<div><dt>Job ID</dt><dd>{job.id}</dd></div>}
  </dl>;
}

function Issue({job}) {
  return (job.code||job.reason)&&<p className="gaming-alert"><strong>{job.code}</strong>{job.reason?' '+job.reason:''}</p>;
}

function SourceHeader({job}) {
  return <div className="gaming-row">
    <div className="gaming-source gaming-run-source"><Thumbnail job={job}/><div><h3>{title(job)}</h3>
      <div className="gaming-run-links"><a href={'https://www.youtube.com/watch?v='+job.video_id} aria-label={'Open source video '+job.video_id}>{job.video_id}</a>
      {job.execution_id&&<RunLink job={job}/>}</div>
    </div></div>
    <span className="gaming-pill">{status(job.state)}</span>
  </div>;
}

function ActivityList({events,empty}) {
  if(!events.length)return <p>{empty}</p>;
  return <ul className="gaming-activity">{events.map((event,index)=><li key={event.id+event.updated+event.state+event.stage+index}>
    <div><strong>{stages[event.stage]} · {status(event.state)}</strong><p className="gaming-meta">
      {event.severity} · {event.video_id}{event.execution_id?' · #'+event.execution_id:''} · {date(event.updated)}</p></div>
    {(event.code||event.reason)&&<p>{[event.code,event.reason].filter(Boolean).join(' · ')}</p>}
  </li>)}</ul>;
}

export function LiveExecution({job,unresolved,onSelect,loaded,online,now,events,disabled,onAction,onHistory}) {
  return <section className="gaming-card gaming-compact"><div className="gaming-row"><h2>Live Execution</h2>
    {unresolved.length>1&&<label className="gaming-unresolved-select">Unresolved execution <select value={job.id} onChange={event=>onSelect(event.target.value)}>
      {unresolved.map(item=><option key={item.id} value={item.id}>{item.execution_id?'#'+item.execution_id+' · ':''}{item.title||item.video_id} · {status(item.state)}</option>)}
    </select></label>}</div>
    {job?<><SourceHeader job={job}/><Pipeline job={job}/><StageProgress job={job}/><Issue job={job}/>
      <RunDetails job={job} now={now} live/><JobActions job={job} disabled={disabled} onAction={onAction}/>
      <details className="gaming-recent-activity"><summary>Recent activity</summary><ActivityList events={events.filter(event=>event.id===job.id).slice(0,5)} empty="No worker updates yet"/></details>
    </>:<div className="gaming-row"><p>{!loaded?'Loading execution…':online?'No unresolved execution':'Worker status unavailable'}</p>
      {loaded&&<button type="button" onClick={onHistory}>Open Run History</button>}</div>}
  </section>;
}

export function RunHistory({jobs,selected,onSelect,now,disabled,onAction,events}) {
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('');
  const states=[...new Set(jobs.map(job=>job.state))].sort();
  const rows=jobs.filter(job=>(!filter||filter===job.state)&&matches(query,job.title,job.video_id,job.execution_id,
    ...[job.started,job.updated].filter(Boolean).flatMap(value=>[date(value),day.format(new Date(value))])));
  const job=rows.find(item=>item.id===selected);
  return <section className="gaming-card gaming-compact"><h2>Run History</h2>
    <div className="gaming-history gaming-run-filters">
      <label>Search runs <input type="search" placeholder="Title, source, execution ID, or date" value={query} onChange={event=>setQuery(event.target.value)}/></label>
      <label>Status <select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">All statuses</option>
        {states.map(state=><option key={state} value={state}>{status(state)}</option>)}</select></label>
      <label>Execution <select value={job?.id??''} onChange={event=>onSelect(event.target.value)}><option value="">Select an execution</option>
        {rows.map(item=><option key={item.id} value={item.id}>{item.title||item.video_id}{item.execution_id?' · #'+item.execution_id:''}</option>)}
      </select></label>
    </div>
    {rows.length?<div className="gaming-table-scroll" tabIndex={0} role="region" aria-label="Run history table"><table className="gaming-data-table">
      <thead><tr>{['Video','Source ID','Execution','Date','Status'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(item=><tr key={item.id} data-selected={job?.id===item.id}>
        <td>{title(item)}</td><td>{item.video_id}</td>
        <td><button aria-pressed={job?.id===item.id} type="button" onClick={()=>onSelect(item.id)}>{item.execution_id?'#'+item.execution_id:'Open run'}</button></td>
        <td>{date(item.started||item.updated)}</td><td>{status(item.state)}</td>
      </tr>)}</tbody></table></div>:<p>{jobs.length?'No matching runs':'No execution records reported yet'}</p>}
    {job&&<div className="gaming-run-details"><SourceHeader job={job}/><Issue job={job}/><RunDetails job={job} now={now}/>
      <Pipeline job={job}/><StageProgress job={job}/><JobActions job={job} disabled={disabled} onAction={onAction}/>
      <details><summary>Reported activity</summary><ActivityList events={events.filter(event=>event.id===job.id)} empty="No worker updates reported"/></details>
      {(job.metrics.segments_failed!=null||job.metrics.segments_reused!=null||job.metrics.downloaded_this_run!=null)&&
        <p className="gaming-meta">{[
          job.metrics.segments_failed!=null&&job.metrics.segments_failed+' invalid segments',
          job.metrics.segments_reused!=null&&job.metrics.segments_reused+' reused checkpoints',
          job.metrics.downloaded_this_run!=null&&job.metrics.downloaded_this_run.toLocaleString()+' bytes downloaded'
        ].filter(Boolean).join(' · ')}</p>}
    </div>}
  </section>;
}

export function SystemLogs({events}) {
  const [query,setQuery]=useState(''),[level,setLevel]=useState('');
  const visible=events.filter(event=>(!level||event.severity===level)&&matches(query,event.title,event.video_id,
    event.execution_id,event.id,event.code,event.reason,stages[event.stage],status(event.state),date(event.updated)));
  return <section className="gaming-card gaming-compact"><h2>System Logs</h2>
    <p className="gaming-meta">Latest worker reports and status changes observed in this session</p>
    <div className="gaming-history">
      <label>Search logs <input type="search" placeholder="Source, execution ID, or message" value={query} onChange={event=>setQuery(event.target.value)}/></label>
      <label>Severity <select value={level} onChange={event=>setLevel(event.target.value)}>
        <option value="">All levels</option><option>Info</option><option>Warning</option><option>Error</option>
      </select></label>
    </div>
    <div className="gaming-log-scroll"><ActivityList events={visible} empty={events.length?'No matching events':'No worker updates yet'}/></div>
  </section>;
}
