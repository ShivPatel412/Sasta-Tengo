'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,Status,State} from '../ui/primitives';
import './master-activity.css';
const labels={projects:'Projects',crm:'Contacts',appointments:'Service inquiries',tasks:'Tasks',automation:'Automation',gaming:'Gaming requests',notifications:'Notifications',ideas:'Idea Vault'};
const tone=s=>s==='failed'?'danger':s==='succeeded'||s==='done'?'success':'neutral';
export default function MasterActivity({refresh}){
 const [data,setData]=useState(null),[error,setError]=useState(false),[filter,setFilter]=useState('all');
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError(false);
  adminApi('master-activity',{signal:controller.signal}).then(value=>{if(!controller.signal.aborted)setData(value);}).catch(()=>{if(!controller.signal.aborted)setError(true);});
  return()=>controller.abort();
 },[refresh]);
 const events=(data?.events||[]).filter(e=>filter==='all'||e.source===filter);
 const unavailable=Object.entries(data?.availability||{}).filter(([,v])=>v==='unavailable').map(([k])=>labels[k]||k);
 return <DesignSurface><section className="master-activity" aria-label="Recent workspace activity"><Card title="Recent activity" description="Latest recorded events and record updates, not a complete audit log.">
 <label htmlFor="master-activity-filter">Activity source</label><select id="master-activity-filter" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All activity</option>{Object.entries(labels).filter(([k])=>k!=='ideas').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
 {error?<State kind="error">Activity could not be loaded. Refresh the overview to retry.</State>:!data?<State kind="loading">Loading recent activity...</State>:<>
 {unavailable.length>0&&<p role="status">Unavailable sources: {unavailable.join(', ')}</p>}
 {events.length?<ol className="master-activity-list">{events.map(e=><li key={e.id}><div><strong>{e.href?<Link href={e.href}>{e.label}</Link>:e.label}</strong>{e.detail&&<p>{e.detail}</p>}<small>{labels[e.source]} · <time dateTime={e.at}>{new Date(e.at).toLocaleString('en-IN')}</time></small></div>{e.status&&<Status tone={tone(e.status)}>{e.status}</Status>}</li>)}</ol>:<State>No recorded activity for this selection.</State>}
 <p className="su-muted">Latest 40 records across available sources. Idea Vault activity is planned.</p>
 </>}
 </Card></section></DesignSurface>;
}
