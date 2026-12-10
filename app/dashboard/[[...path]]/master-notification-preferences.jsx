'use client';
import {useEffect,useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,State,Button} from '../ui/primitives';
const labels={contact:'Contact',request:'Appointment / project request',rsvp:'RSVP',system:'System'};
export default function MasterNotificationPreferences({readOnly}){
 const [policy,setPolicy]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{const c=new AbortController();adminApi('notifications?view=preferences',{signal:c.signal}).then(v=>{if(!c.signal.aborted)setPolicy(v.policy);}).catch(()=>{if(!c.signal.aborted)setError('Notification preferences unavailable.');});return()=>c.abort();},[]);
 async function save(){setBusy(true);setError('');setNotice('');try{const result=await adminApi('notifications',jsonRequest('POST',{action:'preferences',policy}));setPolicy(result.policy);setNotice('Preferences saved. No email was sent or delivery enabled.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <DesignSurface><section id="notification-preferences" tabIndex={-1}><Card title="Notification email preferences" description="Existing outbox preferences. These do not mark in-app records read or enable email delivery.">
 {error&&<State kind="error">{error}</State>}{!policy&&!error?<State kind="loading">Reading preferences…</State>:policy&&<form onSubmit={e=>{e.preventDefault();save();}}>
 {Object.entries(labels).map(([kind,label])=><fieldset key={kind} disabled={readOnly||busy}><legend>{label}</legend>{['admin','client'].map(recipient=><label key={recipient} style={{display:'block',padding:'8px 0'}}><input type="checkbox" checked={policy[kind][recipient]} onChange={e=>setPolicy({...policy,[kind]:{...policy[kind],[recipient]:e.target.checked}})}/>{label+' — '+(recipient==='admin'?'administrator':'submitter')}</label>)}</fieldset>)}
 <Button type="submit" disabled={readOnly||busy}>Save notification preferences</Button></form>}{notice&&<p role="status">{notice}</p>}
 </Card></section></DesignSurface>;
}
