'use client';
import {useEffect,useId,useRef,useState} from 'react';
import Link from 'next/link';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {dateLabel} from '../../../lib/dashboard.mjs';
import {DesignSurface,Card,Grid,State,Button} from '../ui/primitives';
import CrmNotesTimeline from './crm-notes-timeline';
import './crm-foundation.css';

export const submissionLabels={contact:'Contact form',landing:'Landing page',project:'Project inquiry',booking:'Appointment request',service:'Service inquiry'};
function useCrmData(path,refresh){
  const [data,setData]=useState(null),[error,setError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();setData(null);setError(false);
    adminApi(path,{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted)setData(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[path,refresh]);
  return {data,error};
}
export function CrmOverview({refresh,readOnly}){
  const [adding,setAdding]=useState(false),[revision,setRevision]=useState(0);
  const {data,error}=useCrmData('crm/overview',refresh+revision);
  const {data:reminders}=useCrmData('crm-reminders/summary',refresh+revision);
  return <DesignSurface><Card title="CRM overview">
    <div className="crm-actions">
      <Link href="/dashboard/forms">View all submissions</Link><Link href="/dashboard/appointments?kind=bookings">View appointments</Link>
      <Link href="/dashboard/forms#form-management">Open form management</Link><Link href="/dashboard/contacts">Manage contacts</Link>
      <Button disabled={readOnly} onClick={()=>setAdding(true)}>Add contact</Button>
    </div>
    {error?<State kind="error">CRM overview could not load.</State>:!data?<State kind="loading">Loading CRM overview…</State>:<>
      <Grid>{[['Total contacts',data.counts?.contacts],['New inquiries',data.counts?.newInquiries],['Form submissions',data.counts?.submissions],['Requested call follow-ups',data.followups],['Upcoming appointments',data.counts?.upcoming],['Pending reminders',reminders?.pending],['Overdue reminders',reminders?.overdue]].map(([label,value])=><div className="crm-metric" key={label}>{label}<strong>{value??'Unavailable'}</strong></div>)}</Grid>
      <Grid>
        <div><h3>Recent submissions</h3>{data.recent===null?<p>Unavailable</p>:data.recent.length?<ul>{data.recent.map(row=><li key={row.resource+row.id}><Link href={`/dashboard/${row.resource}/${row.id}`}>{submissionLabels[row.submission_kind]}</Link> · {dateLabel(row.created_at,true)}</li>)}</ul>:<p>No submissions.</p>}</div>
        <div><h3>Recent CRM activity</h3>{data.activity===null?<p>Unavailable</p>:data.activity.length?<ul>{data.activity.map(row=><li key={row.resource+row.id}><Link href={`/dashboard/${row.resource}/${row.id}`}>{row.resource==='contacts'?'Contact':'Inquiry'} updated</Link> · {row.lead_status} · {dateLabel(row.updated_at,true)}</li>)}</ul>:<p>No recorded updates.</p>}</div>
        <div><h3>Submissions by source</h3>{data.distribution===null?<p>Unavailable</p>:data.distribution.length?<ul>{data.distribution.map(row=><li key={row.submission_kind}>{submissionLabels[row.submission_kind]} · {row.total}</li>)}</ul>:<p>No submissions.</p>}</div>
      </Grid>
    </>}
  </Card>{adding&&<AddContactDialog onClose={()=>setAdding(false)} onSaved={()=>{setAdding(false);setRevision(n=>n+1);}}/>}</DesignSurface>;
}
export function AddContactDialog({onClose,onSaved}){
  const dialog=useRef(null),id=useId();
  useEffect(()=>{const previous=document.activeElement;dialog.current.showModal();return()=>previous?.focus();},[]);
  return <dialog className="management-dialog" ref={dialog} aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose();}}>
    <h2 id={id}>Add contact</h2><ContactProfile onSaved={onSaved}/><Button onClick={onClose}>Close</Button>
  </dialog>;
}
export function ContactProfile({record,readOnly,onSaved}){
  const [profile,setProfile]=useState(()=>({name:record?.name??'',email:record?.email??'',phone:record?.phone??''}));
  const [warning,setWarning]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function save(event){
    event.preventDefault();if(busy||readOnly)return;
    setBusy(true);setError('');
    try{
      const result=await adminApi('crm/contacts'+(record?'/'+record.id:''),jsonRequest(record?'PUT':'POST',{...profile,confirmDuplicate:warning}));
      onSaved(result);
    }catch(e){setWarning(e.message.startsWith('The email or phone matches'));setError(e.message);}
    finally{setBusy(false);}
  }
  return <form className="crm-profile" onSubmit={save}>
    {error&&<p role="alert">{error}</p>}
    <fieldset disabled={readOnly||busy}>
      {['name','email','phone'].map(key=><label key={key}>{key[0].toUpperCase()+key.slice(1)}<input type={key==='email'?'email':key==='phone'?'tel':'text'} required={key!=='phone'} maxLength={key==='phone'?20:255} value={profile[key]} onChange={event=>{setWarning(false);setError('');setProfile({...profile,[key]:event.target.value});}}/></label>)}
      <Button type="submit">{warning?'Save as separate contact':'Save contact'}</Button>
    </fieldset>
  </form>;
}
export function ContactActivity({id,readOnly=false}){
  const {data,error}=useCrmData('crm/contacts/'+id,0);
  return <DesignSurface><Card title="Contact activity">
    {error?<State kind="error">Contact activity unavailable.</State>:!data?<State kind="loading">Loading contact activity…</State>:<>
      <p>Created {dateLabel(data.createdAt,true)} · Updated {dateLabel(data.updatedAt,true)}</p>
      {data.originalSubmission&&<p>This contact originated from the submission shown here.</p>}
      <h3>Other submissions with matching email or phone</h3>
      {data.submissions.length?<ul>{data.submissions.map(row=><li key={row.id}><Link href={'/dashboard/contacts/'+row.id}>{row.subject||'Contact submission'}</Link></li>)}</ul>:<p>No matching submissions.</p>}
      <h3>Inquiries and appointments with matching email or phone</h3>
      {data.appointments.length?<ul>{data.appointments.map(row=><li key={row.id}><Link href={'/dashboard/appointments/'+row.id}>{row.project_request?'Project inquiry':row.appointment_date?'Appointment':'Service inquiry'} · {row.status}</Link></li>)}</ul>:<p>No matching inquiries or appointments.</p>}
      <p className="su-muted">Matching details are clues for review. No contact relationships are inferred.</p>
      <CrmNotesTimeline entityType="contact" entityId={id} readOnly={readOnly}/>
    </>}
  </Card></DesignSurface>;
}
