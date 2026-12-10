'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {overviewWidgets,widgetStorageKey,normalizeWidgetLayout,moveWidget} from '../../../lib/master-widget-layout.mjs';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,State,Button} from '../ui/primitives';
import MasterKpiCards from './master-kpi-cards';
import MasterHealth from './master-health';
import MasterActivity from './master-activity';
import MasterAutomation from './master-automation';
import MasterProjectOverview,{IdeaOverview} from './master-project-overview';
import MasterNotifications from './master-notifications';
import './master-overview.css';
function useLayout(){
 const [layout,setLayout]=useState(()=>normalizeWidgetLayout(null)),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 useEffect(()=>{try{setLayout(normalizeWidgetLayout(JSON.parse(localStorage.getItem(widgetStorageKey))));}catch{}setLoaded(true);},[]);
 function save(value){setLayout(value);try{localStorage.setItem(widgetStorageKey,JSON.stringify(value));setError('');}catch{setError('Browser storage unavailable. This layout will not survive refresh.');}}
 return {layout,save,loaded,error};
}
function Controls({layout,save,error}){
 const dialog=useRef(null),trigger=useRef(null);
 function close(){dialog.current?.close();trigger.current?.focus();}
 return <DesignSurface><div className="overview-layout-toolbar"><Button onClick={()=>dialog.current.showModal()} ref={trigger}>Customize widgets</Button><span>Layout saved in this browser only.</span></div>
 <dialog className="widget-dialog" ref={dialog} aria-labelledby="widget-dialog-title" onCancel={()=>trigger.current?.focus()}><DesignSurface><h2 id="widget-dialog-title">Customize Overview</h2><p>Local preferences · no server synchronization.</p>
 <label>Density<select aria-label="Widget density" value={layout.density} onChange={e=>save({...layout,density:e.target.value})}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
 <ol>{layout.order.map((id,index)=>{const widget=overviewWidgets.find(w=>w.id===id);return <li key={id}><label><input type="checkbox" checked={!layout.hidden.includes(id)} onChange={e=>save({...layout,hidden:e.target.checked?layout.hidden.filter(x=>x!==id):[...layout.hidden,id]})}/>{widget.label}</label><div><Button aria-label={'Move '+widget.label+' up'} disabled={index===0} onClick={()=>save(moveWidget(layout,id,-1))}>↑</Button><Button aria-label={'Move '+widget.label+' down'} disabled={index===layout.order.length-1} onClick={()=>save(moveWidget(layout,id,1))}>↓</Button></div></li>;})}</ol>
 <Button onClick={()=>save(normalizeWidgetLayout(null))}>Reset default layout</Button><Button onClick={close}>Done</Button>{error&&<p role="alert">{error}</p>}</DesignSurface></dialog></DesignSurface>;
}
export function MasterWidgetSettings(){const state=useLayout();return <section aria-label="Overview preferences"><h2>Overview layout</h2><Controls {...state}/></section>;}
function GamingSummary({refresh}){
 const [data,setData]=useState(null),[error,setError]=useState(false);
 useEffect(()=>{const c=new AbortController();adminApi('gaming-status',{signal:c.signal}).then(v=>{if(!c.signal.aborted)setData(v);}).catch(()=>{if(!c.signal.aborted)setError(true);});return()=>c.abort();},[refresh]);
 return <DesignSurface><Card title="Gaming status" description="Existing worker receipts only; no job actions.">{error?<State kind="error">Gaming status unavailable.</State>:!data?<State kind="loading">Reading gaming status…</State>:<p>{data.online?'V7.1 collector fresh':'V7.1 collector unavailable or stale'} · {data.online?data.jobs.length+' owner-scoped source requests':'Job count unavailable'}</p>}<Link href="/dashboard/gaming-v7">Open Gaming AI V7</Link></Card></DesignSurface>;
}
export default function MasterOverview({refresh,onCreate,readOnly,stats}){
 const state=useLayout(),{layout}=state;
 const panels={
 kpis:<MasterKpiCards refresh={refresh}/>,health:<MasterHealth refresh={refresh}/>,
 projects:<MasterProjectOverview refresh={refresh} onCreate={onCreate} readOnly={readOnly}/>,ideas:<IdeaOverview/>,
 activity:<MasterActivity refresh={refresh}/>,automation:<MasterAutomation refresh={refresh}/>,
 notifications:<MasterNotifications refresh={refresh} readOnly={readOnly}/>,
 crm:<DesignSurface><Card title="CRM overview"><p>Contacts: {stats?.counts?.contacts??'Unavailable'} · Service inquiries: {stats?.counts?.appointments??'Unavailable'}</p><Link href="/dashboard/forms">Open CRM &amp; Forms</Link></Card></DesignSurface>,
 gaming:<GamingSummary refresh={refresh}/>,
 actions:<DesignSurface><Card title="Quick actions"><div className="overview-shortcuts"><Button disabled={readOnly} onClick={onCreate}>Create project</Button><Link href="/dashboard/tasks">Tasks</Link><Link href="/dashboard/projects/github">GitHub approvals</Link><Link href="/dashboard/settings">Settings</Link></div></Card></DesignSurface>
 };
 return <div className="master-overview" data-density={layout.density}><Controls {...state}/><div className="master-widget-grid">{layout.order.filter(id=>!layout.hidden.includes(id)).map(id=><div key={id} data-widget={id}>{panels[id]}</div>)}</div></div>;
}
