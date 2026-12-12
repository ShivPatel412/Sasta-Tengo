'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {overviewWidgets,widgetPresets,widgetStorageKey,normalizeWidgetLayout,moveWidget,reorderWidget} from '../../../lib/master-widget-layout.mjs';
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
 const [layout,setLayout]=useState(()=>normalizeWidgetLayout(null)),[error,setError]=useState('');
 useEffect(()=>{
  function read(){try{setLayout(normalizeWidgetLayout(JSON.parse(localStorage.getItem(widgetStorageKey))));}catch{setError('Could not read this browser’s layout.');}}
  function sync(event){if(event.key===widgetStorageKey||event.key===null)read();}
  read();window.addEventListener('storage',sync);
  return()=>window.removeEventListener('storage',sync);
 },[]);
 function save(value){
  const next=normalizeWidgetLayout(value);
  setLayout(next);
  try{localStorage.setItem(widgetStorageKey,JSON.stringify(next));setError('');}
  catch{setError('This browser could not save your layout.');}
 }
 return {layout,save,error};
}
function Controls({layout,save,error,editing,onEdit}){
 const dialog=useRef(null),trigger=useRef(null);
 return <DesignSurface><div className="overview-layout-toolbar">
  <Button onClick={()=>dialog.current.showModal()} ref={trigger}>Customize widgets</Button>
  {onEdit&&<Button aria-pressed={editing} onClick={onEdit}>{editing?'Done arranging':'Arrange widgets'}</Button>}
 </div>
 <dialog className="widget-dialog" ref={dialog} aria-labelledby="widget-dialog-title" onClose={()=>trigger.current?.focus()}>
  <DesignSurface>
   <h2 id="widget-dialog-title">Widget layout</h2>
   <div className="widget-presets" role="group" aria-label="Layout presets">
    {Object.entries(widgetPresets).map(([name,preset])=><Button key={name} onClick={()=>save(preset)}>{name}</Button>)}
   </div>
   <label>Density<select aria-label="Widget density" value={layout.density} onChange={e=>save({...layout,density:e.target.value})}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
   <ol>{layout.order.map((id,index)=>{
    const {label}=overviewWidgets.find(w=>w.id===id);
    return <li key={id}>
     <label><input type="checkbox" checked={!layout.hidden.includes(id)} onChange={e=>save({...layout,hidden:e.target.checked?layout.hidden.filter(x=>x!==id):[...layout.hidden,id]})}/>{label}</label>
     <div>
      <select aria-label={label+' width'} value={layout.sizes[id]} onChange={e=>save({...layout,sizes:{...layout.sizes,[id]:e.target.value}})}>
       <option value="standard">Standard</option><option value="wide">Wide</option>
      </select>
      <Button aria-label={'Move '+label+' up'} disabled={index===0} onClick={()=>save(moveWidget(layout,id,-1))}>↑</Button>
      <Button aria-label={'Move '+label+' down'} disabled={index===layout.order.length-1} onClick={()=>save(moveWidget(layout,id,1))}>↓</Button>
     </div>
    </li>;
   })}</ol>
   <div className="widget-presets"><Button onClick={()=>save(null)}>Reset default layout</Button><Button onClick={()=>dialog.current.close()}>Done</Button></div>
  </DesignSurface>
 </dialog>
 {error&&<p role="alert">{error}</p>}
 </DesignSurface>;
}
export function MasterWidgetSettings(){const state=useLayout();return <section aria-label="Overview preferences"><h2>Overview layout</h2><Controls {...state}/></section>;}

function GamingSummary({refresh}){
 const [data,setData]=useState(null),[error,setError]=useState(false);
 useEffect(()=>{const c=new AbortController();adminApi('gaming-status',{signal:c.signal}).then(v=>{if(!c.signal.aborted)setData(v);}).catch(()=>{if(!c.signal.aborted)setError(true);});return()=>c.abort();},[refresh]);
 return <DesignSurface><Card title="Gaming status" description="Read-only worker status.">{error?<State kind="error">Gaming status unavailable.</State>:!data?<State kind="loading">Reading gaming status…</State>:<p>{data.online?'V7.1 collector fresh':'V7.1 collector unavailable or stale'} · {data.online?data.jobs.length+' owner-scoped source requests':'Job count unavailable'}</p>}<Link href="/dashboard/gaming-v7">Open Gaming AI V7</Link></Card></DesignSurface>;
}
export default function MasterOverview({refresh,onCreate,readOnly,stats}){
 const state=useLayout(),{layout,save}=state;
 const [editing,setEditing]=useState(false),[target,setTarget]=useState(null);
 const dragging=useRef(null);
 const resize=useRef(null);
 const size=(id,value)=>save({...layout,sizes:{...layout.sizes,[id]:value}});
 function clearDrag(){dragging.current=null;setTarget(null);}
 function pointerTarget(event){
  return document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-widget]')?.dataset.widget;
 }
 function startDrag(event,id){
  if(event.button!==0)return;
  event.currentTarget.setPointerCapture(event.pointerId);
  dragging.current=id;
 }
 function moveDrag(event){
  if(!dragging.current)return;
  const id=pointerTarget(event);
  setTarget(id&&id!==dragging.current?id:null);
 }
 function finishDrag(event){
  const id=pointerTarget(event);
  if(dragging.current&&id&&id!==dragging.current)save(reorderWidget(layout,dragging.current,id));
  clearDrag();
 }
 function startResize(event,id){
  if(event.button!==0)return;
  event.currentTarget.setPointerCapture(event.pointerId);
  resize.current={id,start:event.clientX};
 }
 function finishResize(event,id){
  const current=resize.current;resize.current=null;
  if(current?.id!==id)return;
  const delta=event.clientX-current.start;
  size(id,Math.abs(delta)>24?(delta>0?'wide':'standard'):(layout.sizes[id]==='wide'?'standard':'wide'));
 }
 const panels={
 kpis:<MasterKpiCards refresh={refresh}/>,health:<MasterHealth refresh={refresh}/>,
 projects:<MasterProjectOverview refresh={refresh} onCreate={onCreate} readOnly={readOnly}/>,ideas:<IdeaOverview/>,
 activity:<MasterActivity refresh={refresh}/>,automation:<MasterAutomation refresh={refresh}/>,
 notifications:<MasterNotifications refresh={refresh} readOnly={readOnly}/>,
 crm:<DesignSurface><Card title="CRM overview"><p>Contacts: {stats?.counts?.contacts??'Unavailable'} · Service inquiries: {stats?.counts?.appointments??'Unavailable'}</p><Link href="/dashboard/forms">Open CRM &amp; Forms</Link></Card></DesignSurface>,
 gaming:<GamingSummary refresh={refresh}/>,
 actions:<DesignSurface><Card title="Quick actions"><div className="overview-shortcuts"><Button disabled={readOnly} onClick={onCreate}>Create project</Button><Link href="/dashboard/tasks">Tasks</Link><Link href="/dashboard/projects/github">GitHub approvals</Link><Link href="/dashboard/settings">Settings</Link></div></Card></DesignSurface>
 };
 return <div className="master-overview" data-density={layout.density}>
  <Controls {...state} editing={editing} onEdit={()=>{setEditing(!editing);clearDrag();}}/>
  <div className="master-widget-grid">{layout.order.filter(id=>!layout.hidden.includes(id)).map(id=>{
   const {label}=overviewWidgets.find(w=>w.id===id);
   return <div key={id} data-widget={id} data-span={layout.sizes[id]} data-drop-target={target===id}>
     {editing&&<div className="widget-edit-strip">
      <span className="widget-drag" onPointerDown={event=>startDrag(event,id)} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={clearDrag} title={'Drag '+label} aria-hidden="true">⠿</span>
      <span>{label}</span>
      <button className="widget-size" type="button" aria-label={'Resize '+label} title={'Drag sideways or use Enter to resize '+label}
        onPointerDown={event=>startResize(event,id)} onPointerUp={event=>finishResize(event,id)} onPointerCancel={()=>{resize.current=null;}}
        onClick={event=>{if(event.detail===0)size(id,layout.sizes[id]==='wide'?'standard':'wide');}}>↔</button>
     </div>}
     {panels[id]}
    </div>;
  })}</div>
 </div>;
}
