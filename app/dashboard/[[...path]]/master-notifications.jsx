'use client';
import {createContext,useCallback,useContext,useEffect,useId,useRef,useState} from 'react';
import Link from 'next/link';
import {Bell} from './dashboard-icons';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,Status,State,Button} from '../ui/primitives';
import './master-notifications.css';
const NotificationContext=createContext(null);
export const useNotificationRefresh=()=>useContext(NotificationContext).reload;
export function MasterNotificationProvider({enabled,children}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false);
 useEffect(()=>{
  if(!enabled){setData(null);return;}
  const c=new AbortController();setError('');
  adminApi('master-notifications',{signal:c.signal}).then(v=>{if(!c.signal.aborted)setData(v);}).catch(()=>{if(!c.signal.aborted)setError('Notifications unavailable.');});
  return()=>c.abort();
 },[enabled,revision]);
 const reload=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{
  if(!enabled)return;
  const timer=setInterval(()=>{if(document.visibilityState==='visible')reload();},60000);
  return ()=>clearInterval(timer);
 },[enabled,reload]);

 async function mark(keys){setBusy(true);setError('');try{await adminApi('master-notifications',jsonRequest('POST',{keys}));reload();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <NotificationContext.Provider value={{data,error,busy,reload,mark}}>{children}</NotificationContext.Provider>;
}
export default function MasterNotifications({bell=false,buttonRef,readOnly=true}){
 const {data,error,busy,reload,mark}=useContext(NotificationContext);
 const [open,setOpen]=useState(false),[filter,setFilter]=useState('all');
 const dialog=useRef(null),internalTrigger=useRef(null),id=useId();
 const trigger=buttonRef||internalTrigger;

 useEffect(()=>{if(open)dialog.current?.showModal();else if(dialog.current?.open)dialog.current.close();},[open]);
 const rows=(data?.data||[]).filter(e=>filter==='all'||e.category===filter);

 function close(){setOpen(false);trigger.current?.focus();}
 const content=<><div className="notification-heading"><h2 id={id}>Notifications</h2><Button onClick={reload}>Refresh notifications</Button></div>
 <p className="su-muted">Latest 50 available records · email queue states are not in-app delivery receipts.</p>
 <label>Notification category<select aria-label="Notification category" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All categories</option>{['crm','appointments','approvals','automation','gaming','system','delivery','health'].map(k=><option key={k}>{k}</option>)}</select></label>
 {error&&<State kind="error">{error}</State>}{!data&&!error?<State kind="loading">Loading notifications…</State>:data&&<>
 {Object.values(data.availability).includes('unavailable')&&<p role="status">Some notification sources are unavailable.</p>}
 {!data.readStateAvailable&&<p>Read state unavailable. Unread totals are not reported.</p>}
 {rows.length?<ol className="notification-list">{rows.map(e=><li key={e.key}><div><Link href={e.href}>{e.label}</Link><small><time dateTime={e.at}>{new Date(e.at).toLocaleString('en-IN')}</time></small>{e.detail&&<p>{e.detail}</p>}</div><Status tone={e.severity}>{e.severity}</Status>{e.read===false&&<Button disabled={readOnly||busy} onClick={()=>mark([e.key])}>Mark read</Button>}</li>)}</ol>:<State>No notifications in this category.</State>}
 <Button disabled={readOnly||busy||!data.unread} onClick={()=>mark(data.data.filter(e=>e.read===false).map(e=>e.key))}>Mark latest records read</Button></>}
 <p><Link href="/dashboard/settings#notification-preferences">Notification preferences</Link> · Idea Vault reminders planned.</p></>;
 if(!bell)return <DesignSurface><Card title="Notification history">{content}</Card></DesignSurface>;
 return <><button ref={trigger} className="notification-bell" aria-label={'Notifications'+(data?.unread!=null?' · '+data.unread+' unread in latest 50':'')} aria-haspopup="dialog" onClick={()=>setOpen(true)}><Bell size={18} aria-hidden="true"/>{data?.unread>0&&<span className="notification-count" aria-hidden="true">{data.unread}</span>}</button><dialog ref={dialog} aria-labelledby={id} className="notification-dialog" onCancel={e=>{e.preventDefault();close();}} onClose={()=>setOpen(false)}><DesignSurface><Button onClick={close}>Close notifications</Button>{content}</DesignSurface></dialog></>;
}
