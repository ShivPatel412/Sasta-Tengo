'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {dayKey,displayDay,monthOf,shiftDay,shivDate,shivTime,weekOf} from './shiv-day.mjs';
import {usePersonalRecords} from './shiv-local';
import {ChevronLeft,ChevronRight,Plus} from './dashboard-icons';

const monthText=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',month:'long',year:'numeric'});
const weekday=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short'});
const views=['Month','Week','Day','Agenda'];

export default function ShivCalendar({user}){
  const today=dayKey(new Date());
  const [selected,setSelected]=useState(today),[view,setView]=useState('Month');
  const [feed,setFeed]=useState(null),[projects,setProjects]=useState(null),[draft,setDraft]=useState(null);
  const editor=useRef(null);
  const {records,save,error}=usePersonalRecords(user,'calendar-v1');
  const [start,end]=monthOf(selected);
  const firstDay=weekOf(start)[0],lastDay=weekOf(end)[6];
  useEffect(()=>{
    const c=new AbortController(),opts={signal:c.signal};
    Promise.allSettled([
      adminApi('tasks-v2?due_from='+firstDay+'&due_to='+lastDay+'&limit=100',opts),
      adminApi('crm-appointments?from='+shiftDay(firstDay,-1)+'&to='+shiftDay(lastDay,1)+'&tz=Asia%2FKolkata&limit=200',opts)
    ]).then(([tasks,appointments])=>{if(!c.signal.aborted)setFeed({firstDay,tasks:tasks.value,appointments:appointments.value});});
    return()=>c.abort();
  },[firstDay,lastDay]);
  useEffect(()=>{
    const c=new AbortController(),opts={signal:c.signal};
    (async()=>{
      try{
        const list=await adminApi('project-workspace',opts);
        const eligible=list.data.filter(p=>p.milestone_total>0);
        const details=await Promise.allSettled(eligible.slice(0,10).map(p=>adminApi('project-workspace/'+p.id,opts)));
        if(!c.signal.aborted)setProjects({
          milestones:details.flatMap(result=>result.value?.milestones??[]),
          partial:eligible.length>10||list.data.length>=200||details.some(r=>r.status==='rejected')
        });
      }catch{if(!c.signal.aborted)setProjects({milestones:[],partial:true});}
    })();
    return()=>c.abort();
  },[]);
  const current=feed?.firstDay===firstDay?feed:null;
  const entries=[
    ...(records??[]).map(r=>({...r,key:'p'+r.id,kind:'Personal'})),
    ...(current?.tasks?.data??[]).map(t=>({key:'t'+t.id,date:t.due_date,title:t.title,kind:'Task',href:'/dashboard/tasks'})),
    ...(current?.appointments?.data??[]).filter(a=>a.appointment_date&&a.status!=='cancelled').map(a=>({
      key:'a'+a.id,date:dayKey(new Date(a.appointment_date)),time:shivTime.format(new Date(a.appointment_date)),title:a.client_name,
      kind:'Appointment',href:'/dashboard/appointments/'+a.id
    })),
    ...(projects?.milestones??[]).filter(m=>m.due_date).map(m=>({key:'m'+m.id,date:m.due_date.slice(0,10),title:m.title,kind:'Milestone',href:'/dashboard/projects'}))
  ].filter(r=>r.date>=firstDay&&r.date<=lastDay).sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title));
  const days=view==='Month'?Array.from({length:Math.round((displayDay(lastDay)-displayDay(firstDay))/86400000)+1},(_,i)=>shiftDay(firstDay,i)):weekOf(selected);
  const list=view==='Agenda'?entries.filter(r=>r.date>=selected&&r.date<=end):entries.filter(r=>r.date===selected);
  const rangeMissing=current&&(!current.tasks||!current.appointments||
    current.tasks.count>current.tasks.data.length||current.appointments.count>current.appointments.data.length);
  function move(direction){
    setSelected(view==='Month'||view==='Agenda'?monthOf(selected,direction)[0]:shiftDay(selected,direction*(view==='Week'?7:1)));
  }
  function open(record){
    setDraft(record??{title:'',date:selected,time:''});
    editor.current.showModal();
  }
  function submit(event){
    event.preventDefault();
    const row={id:draft.id??crypto.randomUUID(),title:draft.title.trim(),date:draft.date,time:draft.time};
    if(!row.title)return;
    if(save([...records.filter(r=>r.id!==row.id),row])){setSelected(row.date);editor.current.close();}
  }
  return <section className="shiv-planner" aria-label="Calendar">
    <header className="shiv-page-heading"><div><h1>Calendar</h1><p>Appointments, deadlines and personal plans · Asia/Kolkata</p></div>
      <button className="button primary" type="button" disabled={!records} onClick={()=>open()}><Plus size={16}/> New personal event</button></header>
    <div className="shiv-card shiv-panel">
      <div className="shiv-planner-toolbar">
        <div role="group" aria-label="Calendar view">{views.map(label=><button type="button" key={label} aria-pressed={view===label} onClick={()=>setView(label)}>{label}</button>)}</div>
        <div><button type="button" aria-label="Previous period" onClick={()=>move(-1)}><ChevronLeft size={18}/></button>
          <button type="button" onClick={()=>setSelected(today)}>Today</button>
          <button type="button" aria-label="Next period" onClick={()=>move(1)}><ChevronRight size={18}/></button>
          <input type="month" aria-label="Month and year" value={selected.slice(0,7)} onChange={e=>{if(e.target.value)setSelected(e.target.value+'-01');}}/></div>
      </div>
      <h2>{view==='Day'?shivDate.format(displayDay(selected)):monthText.format(displayDay(selected))}</h2>
      {['Week','Month'].includes(view)&&<div className="shiv-calendar-grid" aria-label={view+' date grid'}>
        {weekOf(selected).map(key=><span className="shiv-weekday" key={key}>{weekday.format(displayDay(key))}</span>)}
        {days.map(key=>{
          const dayEntries=entries.filter(r=>r.date===key);
          return <button type="button" className="shiv-calendar-day" key={key} data-outside={key<start||key>end} aria-pressed={key===selected}
            aria-current={key===today?'date':undefined} aria-label={shivDate.format(displayDay(key))+', '+dayEntries.length+' events'} onClick={()=>setSelected(key)}>
            <strong>{Number(key.slice(8))}</strong><span className="shiv-calendar-tags">{dayEntries.slice(0,2).map(r=><span key={r.key} data-kind={r.kind}>{r.title}</span>)}</span>
            {dayEntries.length>2&&<small>+{dayEntries.length-2}</small>}
          </button>;
        })}
      </div>}
      <p className="shiv-empty">{!current||!projects?'Loading connected calendars…':rangeMissing||projects.partial?'Some connected calendar items are unavailable or outside the result limit.':'Personal events are saved in this browser.'}</p>
    </div>
    <div className="shiv-day-grid">
      <section className="shiv-card shiv-panel"><h2>{view==='Agenda'?'Agenda':shivDate.format(displayDay(selected))}</h2>
        {list.length?<ul>{list.map(r=><li key={r.key}><span><strong>{r.title}</strong><small>{view==='Agenda'?r.date+' · ':''}{r.kind}{r.time?' · '+r.time:''}</small></span>
          {r.href?<Link href={r.href}>Open</Link>:<button type="button" onClick={()=>open(r)}>Edit</button>}</li>)}</ul>:<p className="shiv-empty">No events in this view.</p>}</section>
      <section className="shiv-card shiv-panel"><h2>Month highlights</h2><ul>
        {['Appointment','Task','Milestone','Personal'].map(kind=><li key={kind}><span>{kind}</span><strong>{entries.filter(r=>r.kind===kind&&r.date>=start&&r.date<=end).length}</strong></li>)}
      </ul><Link href="/dashboard/automations">Workflow schedules ↗</Link></section>
    </div>
    {error&&<p role="alert">{error}</p>}
    <dialog ref={editor} className="shiv-edit" aria-labelledby="shiv-event-title">{draft&&<form onSubmit={submit}>
      <h2 id="shiv-event-title">{draft.id?'Edit personal event':'New personal event'}</h2>
      <label>Title<input required maxLength={100} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      <label>Date<input required type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
      <label>Time<input type="time" value={draft.time} onChange={e=>setDraft({...draft,time:e.target.value})}/></label>
      {error&&<p role="alert">{error}</p>}
      <div>{draft.id&&<button type="button" onClick={()=>{if(save(records.filter(r=>r.id!==draft.id)))editor.current.close();}}>Delete event</button>}
        <button type="button" onClick={()=>editor.current.close()}>Cancel</button><button className="button primary" type="submit">Save event</button></div>
    </form>}</dialog>
  </section>;
}
