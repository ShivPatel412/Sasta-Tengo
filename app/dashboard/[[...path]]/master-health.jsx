'use client';
import {useEffect,useState} from 'react';
import {masterHealthView} from '../../../lib/master-health-view.mjs';
import {DesignSurface,Card,Grid,Status,Button,State} from '../ui/primitives';
import './master-health.css';
const size=n=>n===null?'Unavailable':(n/1024**3).toFixed(2)+' GiB';
const tone=s=>['healthy','available','running','reported_online'].includes(s)?'success':['unhealthy','unavailable'].includes(s)?'danger':s==='degraded'?'warning':'neutral';
const labels={reported_online:'Reported online',unknown:'Unknown'};
function Capacity({label,value,unit='bytes'}){
 const format=n=>unit==='MiB'?n.toLocaleString('en-IN')+' MiB':size(n);
 return <div className="master-health-capacity"><strong>{label}</strong>{value?<><progress aria-label={label} max={100} value={value.percent}/><span>{format(value.used)} / {format(value.total)} · {value.percent}%</span></>:<span>Unavailable</span>}</div>;
}
export default function MasterHealth({refresh}){
 const [data,setData]=useState(null),[error,setError]=useState(false),[busy,setBusy]=useState(true),[revision,setRevision]=useState(0),[now,setNow]=useState(Date.now);
 useEffect(()=>{
  let active=true,controller=null;
  async function load(){
   if(document.hidden||controller)return;
   controller=new AbortController();const current=controller;let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;current.abort();},12000);setBusy(true);
   try{
    const response=await fetch('/api/admin/backend-health',{cache:'no-store',signal:current.signal});
    if(response.status===401){window.location.assign('/dashboard/login');return;}
    if(![200,503].includes(response.status))throw Error('Unavailable');
    const result=await response.json();if(!result.checked_at||!result.resources)throw Error('Invalid response');
    if(active){setData(result);setError(false);setNow(Date.now());}
   }catch{if(active&&(timedOut||!current.signal.aborted))setError(true);}
   finally{clearTimeout(timeout);controller=null;if(active)setBusy(false);}
  }
  load();const timer=setInterval(()=>{setNow(Date.now());load();},30000);
  function visible(){if(!document.hidden)load();}
  document.addEventListener('visibilitychange',visible);
  return()=>{active=false;clearInterval(timer);controller?.abort();document.removeEventListener('visibilitychange',visible);};
 },[refresh,revision]);
 const view=masterHealthView(data,now);
 return <DesignSurface><section className="master-health" aria-label="Server health metrics">
 <div className="master-health-heading"><h2>Server health</h2><Status tone={tone(view.status)}>{view.status}</Status><Button disabled={busy} onClick={()=>setRevision(v=>v+1)}>Refresh health</Button></div>
 {busy&&!data?<State kind="loading">Reading health metrics...</State>:<>
 {error&&<State kind="error">Health refresh failed. Last reported values expire after two minutes.</State>}
 <Grid><Card title="Application CPU" description="Process CPU, not Windows host utilization"><strong>{view.cpu===null?'Unavailable':view.cpu.toFixed(1)+'%'}</strong></Card>
 <Card title="Memory" description="OS-reported memory scope, not verified Windows host RAM"><Capacity label="Reported OS memory" value={view.memory}/><p>Application RSS: {size(view.processMemory)}</p></Card>
 <Card title="Media storage" description="Filesystem containing the media directory"><Capacity label="Disk usage" value={view.storage}/></Card>
 <Card title="GPU memory" description="Existing gaming collector"><Capacity label="VRAM usage" value={view.gpu} unit="MiB"/></Card></Grid>
 <Card title="Service availability">{view.services.map(s=><div className="master-health-service" key={s.label}><span>{s.label}</span><Status tone={tone(s.status)}>{labels[s.status]||s.status}</Status></div>)}</Card>
 {view.alerts.length>0&&<Card title="Health alerts">{view.alerts.map(a=><p key={a}>{a.toLowerCase().replaceAll('_',' ')}</p>)}</Card>}
 <p className="su-muted">{view.checkedAt?'Checked: '+new Date(view.checkedAt).toLocaleString('en-IN'):'No fresh health snapshot'} · Read-only polling every 30 seconds while visible.</p>
 </>}
 </section></DesignSurface>;
}
