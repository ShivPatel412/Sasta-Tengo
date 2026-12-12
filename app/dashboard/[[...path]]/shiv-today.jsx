'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {dayKey,displayDay,greetingAt,shiftDay,shivDate,shivTime,weekOf} from './shiv-day.mjs';
import {ArrowUpRight,CalendarDays,Check,ChevronLeft,ChevronRight,List} from './dashboard-icons';

const weekDay=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short'});
const monthLabel=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',month:'long',year:'numeric'});

function TodayCard({title,href,icon:Icon,children}){
  return <section className="shiv-card"><header><div><Icon size={19} aria-hidden="true"/><h2>{title}</h2></div>
    <Link href={href} aria-label={'Open '+title}><ArrowUpRight size={17}/></Link></header>{children}</section>;
}

export default function ShivToday({user,refresh,children}){
  const [now,setNow]=useState(()=>new Date());
  const [picked,setPicked]=useState(null);
  const today=dayKey(now),selected=picked??today,week=weekOf(selected),from=week[0],to=week[6];
  const [data,setData]=useState(null),[health,setHealth]=useState(null);
  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{
    const controller=new AbortController(),opts={signal:controller.signal};
    Promise.allSettled([
      adminApi('tasks-v2?due_from='+from+'&due_to='+to+'&limit=100',opts),
      adminApi('crm-appointments?from='+from+'&to='+to+'&tz=Asia%2FKolkata&limit=100',opts)
    ]).then(([tasks,appointments])=>{
      if(!controller.signal.aborted)setData({from,tasks:tasks.value,appointments:appointments.value});
    });
    return()=>controller.abort();
  },[from,to,refresh]);
  useEffect(()=>{
    const controller=new AbortController();
    const load=async()=>{
      try{
        const res=await fetch('/api/admin/backend-health',{signal:controller.signal,cache:'no-store'});
        const result=await res.json();
        if(!controller.signal.aborted)setHealth(result.checked_at?result:null);
      }catch{if(!controller.signal.aborted)setHealth(null);}
    };
    void load();const timer=setInterval(()=>{if(!document.hidden)void load();},60000);
    return()=>{controller.abort();clearInterval(timer);};
  },[refresh]);
  const current=data?.from===from?data:null;
  const tasks=current?.tasks?.data.filter(t=>t.due_date===selected);
  const schedule=current?.appointments?.data.filter(a=>a.appointment_date&&dayKey(new Date(a.appointment_date))===selected&&a.status!=='cancelled')
    .sort((a,b)=>new Date(a.appointment_date)-new Date(b.appointment_date));
  const fullTasks=current?.tasks?.count===current?.tasks?.data.length;
  const fullSchedule=current?.appointments?.count===current?.appointments?.data.length;
  const complete=tasks?.filter(t=>t.status==='done').length;
  const progress=tasks?.length&&fullTasks?Math.round(complete/tasks.length*100):null;
  const status=health&&Date.now()-Date.parse(health.checked_at)<120000?health.status:null;
  return <div className="shiv-today">
    <section className="shiv-hero" aria-labelledby="shiv-greeting">
      <div className="shiv-hero-copy">
        <p className="shiv-hero-date">{shivDate.format(now)}</p>
        <h1 id="shiv-greeting">{greetingAt(now)}, {user?.name?.trim().split(/\s+/)[0]||'Shiv'}.</h1>
        <p>{selected===today?'Your day at a glance.':'Your schedule and tasks for '+shivDate.format(displayDay(selected))+'.'}</p>
        <Link href="/dashboard/server" className="shiv-health" data-state={status??'unknown'}><i aria-hidden="true"/>{status==='healthy'?'Server healthy':status==='degraded'?'Server degraded':status==='unhealthy'?'Server unhealthy':'Health unavailable'}</Link>
      </div>
      <div className="shiv-orbit" aria-hidden="true"><i/><i/><i/><i/><i/><i/></div>
      <div className="shiv-focus">
        <span>Daily progress</span><strong>{progress===null?'—':progress+'%'}</strong>
        {progress!==null&&<progress aria-label="Daily task progress" max="100" value={progress}/>}
        <small>{tasks&&fullTasks?(tasks.length?complete+' of '+tasks.length+' tasks complete':'No tasks due'):current?'Task progress unavailable':'Loading tasks'}</small>
      </div>
    </section>
    <section className="shiv-week" aria-label="Week planner">
      <header><h2>{monthLabel.format(displayDay(selected))}</h2><div>
        <button type="button" aria-label="Previous week" onClick={()=>setPicked(shiftDay(selected,-7))}><ChevronLeft size={18}/></button>
        <button type="button" onClick={()=>setPicked(null)}>Today</button>
        <button type="button" aria-label="Next week" onClick={()=>setPicked(shiftDay(selected,7))}><ChevronRight size={18}/></button>
      </div></header>
      <div className="shiv-days">{week.map(key=>{
        const date=displayDay(key),done=current?.tasks?.data.some(t=>t.due_date===key&&t.status==='done');
        return <button type="button" key={key} aria-pressed={selected===key} aria-label={shivDate.format(date)+(done?', completed tasks':'')} onClick={()=>setPicked(key)}>
          <span>{weekDay.format(date)}</span><strong>{Number(key.slice(-2))}</strong><i className={done?'is-done':''} aria-hidden="true"/>
        </button>;
      })}</div>
    </section>
    <div className="shiv-day-grid">
      <TodayCard title="Schedule" href="/dashboard/appointments" icon={CalendarDays}>
        {schedule?.length?<ul>{schedule.slice(0,5).map(a=><li key={a.id}><span><strong>{a.client_name}</strong><small>{a.service_title||'Appointment'}</small></span><time dateTime={a.appointment_date}>{shivTime.format(new Date(a.appointment_date))}</time></li>)}</ul>:
          <p className="shiv-empty">{schedule?(fullSchedule?'No appointments scheduled.':'Earlier events may be outside this preview.'):current?'Schedule unavailable.':'Loading schedule…'}</p>}
        {(schedule?.length>5||schedule&&!fullSchedule)&&<Link href="/dashboard/appointments">View all appointments</Link>}
      </TodayCard>
      <TodayCard title="Tasks" href="/dashboard/tasks" icon={List}>
        {tasks?.length?<ul>{tasks.slice(0,5).map(t=><li key={t.id}><span><strong>{t.title}</strong><small>{t.status.replaceAll('_',' ')}</small></span>{t.status==='done'?<Check size={18} aria-label="Completed"/>:<span className="shiv-task-tag">{t.priority}</span>}</li>)}</ul>:
          <p className="shiv-empty">{tasks?(fullTasks?'No tasks due.':'More tasks are available in Workspace.'):current?'Tasks unavailable.':'Loading tasks…'}</p>}
        {(tasks?.length>5||tasks&&!fullTasks)&&<Link href="/dashboard/tasks">View all tasks</Link>}
      </TodayCard>
    </div>
    <section className="shiv-detail"><h2>Workspace activity</h2>{children}</section>
  </div>;
}
