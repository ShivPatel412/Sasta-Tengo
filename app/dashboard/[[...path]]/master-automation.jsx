'use client';
import {useEffect,useState} from 'react';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,Grid,Status,State,Button,Table} from '../ui/primitives';
import './master-automation.css';
const fmt=n=>n===null||n===undefined?'Unavailable':new Intl.NumberFormat('en-IN').format(n);
const duration=n=>n===null?'Unavailable':(n/1000).toFixed(2)+' s';
const time=v=>v?new Date(v).toLocaleString('en-IN'):'Not reported';
const tone=s=>s==='failed'?'danger':s==='succeeded'?'success':['uncertain','running'].includes(s)?'warning':'neutral';
export default function MasterAutomation({refresh}){
 const [data,setData]=useState(null),[error,setError]=useState(false),[status,setStatus]=useState(''),[integration,setIntegration]=useState(''),[page,setPage]=useState(1);
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError(false);
  const params=new URLSearchParams({status,integration,page:String(page)});
  adminApi('master-automation?'+params,{signal:controller.signal}).then(v=>{if(!controller.signal.aborted)setData(v);}).catch(()=>{if(!controller.signal.aborted)setError(true);});
  return()=>controller.abort();
 },[refresh,status,integration,page]);
 const s=data?.summary,h=data?.history;
 return <DesignSurface><section className="master-automation" aria-label="Automation execution overview">
 <h2>Automation overview</h2>
 <p className="su-muted">Tracked backend executions only. Not a complete n8n execution inventory. Read-only; no dispatch or retry actions.</p>
 {error?<State kind="error">Automation information unavailable. Refresh to retry.</State>:!data?<State kind="loading">Loading automation history...</State>:<>
 <Grid><Card title="Tracked executions" description="Last 7 days UTC"><strong>{fmt(s?.total)}</strong></Card>
 <Card title="Success rate" description="Succeeded / (succeeded + failed)"><strong>{s?.successRate==null?'Unavailable':s.successRate+'%'}</strong></Card>
 <Card title="Failed executions" description="Last 7 days UTC"><strong>{fmt(s?.counts.failed)}</strong></Card>
 <Card title="Average duration" description="Succeeded and failed executions"><strong>{s?duration(s.averageDurationMs):'Unavailable'}</strong></Card></Grid>
 {s&&<Card title="Execution status">{Object.entries(s.counts).map(([key,n])=><div className="master-automation-line" key={key}><Status tone={tone(key)}>{key}</Status><strong>{fmt(n)}</strong></div>)}</Card>}
 <Card title="Recent execution history">
 <div className="master-automation-filters"><label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">All statuses</option>{['queued','running','succeeded','failed','uncertain','cancelled'].map(v=><option key={v}>{v}</option>)}</select></label><label>Provider<select value={integration} onChange={e=>{setIntegration(e.target.value);setPage(1);}}><option value="">All providers</option>{['github','n8n','gaming','job_hunter'].map(v=><option key={v}>{v}</option>)}</select></label></div>
 {!h?<State kind="error">Execution history unavailable.</State>:h.data.length?<Table caption="Tracked execution history" columns={[{key:'workflow',label:'Workflow'},{key:'status',label:'Status'},{key:'started',label:'Started'},{key:'duration',label:'Duration'},{key:'review',label:'Review'}]} rows={h.data.map(r=>({id:r.id,workflow:<>{r.workflow||'Unnamed workflow'}<br/><small>{r.integration}</small></>,status:<Status tone={tone(r.status)}>{r.status}{r.stale?' · stale':''}</Status>,started:time(r.startedAt),duration:duration(r.durationMs),review:<>{r.retryEligible?'Eligible for manual review':'Not eligible'}{r.errorCode&&<><br/><small>{r.errorCode}</small></>}</>}))}/>:<State>No tracked executions match.</State>}
 {h&&<div className="master-automation-filters"><Button disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><span>Page {h.page} · {fmt(h.total)} records</span><Button disabled={h.page*h.limit>=h.total} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
 </Card>
 <Card title="Workflow health" description="Recorded last success/failure and five-minute failure/stale indicators; not live provider connectivity.">
 {data.workflows===null?<State kind="error">Workflow health unavailable.</State>:data.workflows.length?<Table caption="Tracked workflow health" columns={[{key:'name',label:'Workflow'},{key:'success',label:'Last success'},{key:'failure',label:'Last failure'},{key:'recent',label:'Recent failures'},{key:'stale',label:'Stale jobs'}]} rows={data.workflows.map((w,i)=>({id:w.integration+':'+w.id+':'+i,name:w.name||'Unnamed',success:time(w.lastSuccess),failure:time(w.lastFailure),recent:fmt(w.recentFailures),stale:fmt(w.staleJobs)}))}/>:<State>No tracked workflows yet.</State>}
 </Card></>}
 </section></DesignSurface>;
}
