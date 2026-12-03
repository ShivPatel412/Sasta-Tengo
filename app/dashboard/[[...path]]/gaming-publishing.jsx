import {useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {InstagramLogo,YoutubeLogo} from './dashboard-icons';
import {publishingDays,studioDay,studioTimeZone} from '../../../lib/gaming-studio.mjs';

const monthFormat=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const dayFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'full',timeZone:'UTC'});
const timeFormat=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:studioTimeZone});
const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:studioTimeZone});
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const categories=['Draft','Published','Scheduled'];
const platforms={instagram:{label:'Instagram',Icon:InstagramLogo},youtube:{label:'YouTube',Icon:YoutubeLogo}};

function ReelList({entries,empty,showDate=false}) {
  if(!entries.length)return <p className="gaming-empty">{empty}</p>;
  return <ul className="gaming-calendar-reels">{entries.map(({clip,releases})=><li key={clip.id} className="gaming-calendar-reel">
    <div><strong>{clip.title||'Generated reel'}</strong><div className="gaming-calendar-times">
      {[...new Map(releases.map(release=>[release.status+release.at,release])).values()].map(({at,status})=>
        <span key={status+at}>{status} <time dateTime={at}>{(showDate?dateFormat:timeFormat).format(new Date(at))} IST</time></span>)}
    </div>
    {clip.render_status==='PRIVATE_RENDERED'&&<div>
      <p className="gaming-meta">Private · Unapproved · {clip.qa_status?.replaceAll('_',' ').toLowerCase()||'QA pending'}</p>
      <video controls preload="metadata" poster={clip.cover} src={clip.preview} style={{maxWidth:270,width:'100%'}}/>
      <p><a href={clip.download}>Download private reel</a></p>
    </div>}
    <details><summary>Reel details</summary>
      <dl>{clip.render_status==='PRIVATE_RENDERED'&&<>
        <div><dt>Duration</dt><dd>{clip.duration_seconds} sec</dd></div>
        <div><dt>Resolution</dt><dd>{clip.width} × {clip.height} · {clip.fps} FPS</dd></div>
        <div><dt>QA</dt><dd>{clip.qa_status?.replaceAll('_',' ').toLowerCase()}</dd></div>
      </>}<div><dt>Caption Mode</dt><dd>{clip.caption_mode==='none'?'No captions':clip.caption_mode==='full'?'Full captions':clip.caption_mode==='selective'?'Selective captions':'Not reported'}</dd></div>
      {clip.caption_fallback_reason&&<div><dt>Caption fallback</dt><dd>{clip.caption_fallback_reason.replaceAll('_',' ').toLowerCase()}</dd></div>}</dl>
    </details></div>
    <div className="gaming-calendar-platforms">{Object.entries(platforms).map(([key,{Icon,label}])=>{
      const published=clip[key]?.url;
      if(published)return <a key={key} href={published} target="_blank" rel="noopener noreferrer" aria-label={'Open '+label+' post'} title={label}><Icon size={16} aria-hidden="true"/></a>;
      if(releases.some(release=>release.status==='Scheduled'&&release.platform===key))
        return <span key={key} role="img" aria-label={label+' scheduled'} title={label+' scheduled'}><Icon size={16} aria-hidden="true"/></span>;
      return null;
    })}</div>
  </li>)}</ul>;
}

export function PublishingCalendar({clips,available}) {
  const today=studioDay(new Date());
  const [selected,setSelected]=useState(today);
  const month=selected.slice(0,7);
  const [year,number]=month.split('-').map(Number);
  const first=new Date(Date.UTC(year,number-1,1));
  const offset=(first.getUTCDay()+6)%7;
  const dayCount=new Date(Date.UTC(year,number,0)).getUTCDate();
  const byDay=publishingDays(clips,month);
  const monthLabel=monthFormat.format(first);
  function moveMonth(step){
    const next=new Date(Date.UTC(year,number-1+step,1)).toISOString().slice(0,10);
    setSelected(next.slice(0,7)===today.slice(0,7)?today:next);
  }
  return <section className="gaming-card" aria-labelledby="gaming-calendar-title">
    <div className="gaming-row"><h2 id="gaming-calendar-title">Publishing calendar</h2><span className="gaming-meta">IST</span></div>
    <div className="gaming-publishing-layout">
      <div>
        <div className="gaming-row gaming-month"><strong aria-live="polite">{monthLabel}</strong><div className="gaming-calendar-nav">
          <button type="button" onClick={()=>setSelected(today)} disabled={selected===today}>Today</button>
          <button type="button" aria-label="Previous month" onClick={()=>moveMonth(-1)}><ChevronLeft size={16} aria-hidden="true"/></button>
          <button type="button" aria-label="Next month" onClick={()=>moveMonth(1)}><ChevronRight size={16} aria-hidden="true"/></button>
        </div></div>
        <table className="gaming-calendar" aria-label={monthLabel}>
          <thead><tr>{weekdays.map(day=><th scope="col" key={day}><abbr title={day}>{day.slice(0,3)}</abbr></th>)}</tr></thead>
          <tbody>{Array.from({length:Math.ceil((offset+dayCount)/7)},(_,week)=><tr key={week}>{weekdays.map((day,index)=>{
            const number=week*7+index-offset+1;
            if(number<1||number>dayCount)return <td key={day}/>;
            const key=month+'-'+String(number).padStart(2,'0');
            const count=byDay.get(key)?.length??0;
            return <td key={day}><button type="button" aria-pressed={key===selected} aria-current={key===today?'date':undefined}
              aria-controls="gaming-calendar-agenda" aria-label={dayFormat.format(new Date(key))+(count?', '+count+' '+(count===1?'reel':'reels'):'')} onClick={()=>setSelected(key)}>
              <time dateTime={key}>{number}</time>{count>0&&<span className="gaming-calendar-count" aria-hidden="true">{count}</span>}
            </button></td>;
          })}</tr>)}</tbody>
        </table>
      </div>
      <div className="gaming-calendar-day" id="gaming-calendar-agenda">
        <h3 aria-live="polite">{selected===today?'Today · ':''}{dayFormat.format(new Date(selected))}</h3>
        <ReelList entries={byDay.get(selected)??[]} empty={available?'No scheduled or published reels for this date':'Publishing data unavailable'}/>
      </div>
    </div>
  </section>;
}

export function ReelLibrary({clips,available,category,onChange}) {
  const entries=clips.flatMap(clip=>{
    const publications=Object.keys(platforms).flatMap(platform=>clip[platform]?[{...clip[platform],status:'Published'}]:[]);
    const scheduled=(clip.schedule??[]).filter(release=>release.platform?!clip[release.platform]:!(clip.instagram&&clip.youtube));
    if(category==='Published'&&publications.length)return [{clip,releases:publications.filter(item=>Number.isFinite(Date.parse(item.at)))}];
    if(category==='Scheduled'&&scheduled.length)return [{clip,releases:scheduled.map(release=>({...release,status:'Scheduled'}))}];
    if(category==='Draft'&&!publications.length&&!scheduled.length&&(['RENDERED','PRIVATE_RENDERED'].includes(clip.render_status)||clip.delivery?.awaitingDate))return [{clip,releases:[]}];
    return [];
  });
  if(category==='Scheduled')entries.sort((a,b)=>a.releases[0].at.localeCompare(b.releases[0].at));
  return <section className="gaming-card"><h2>Reels</h2>
    <nav className="gaming-tabs gaming-reel-tabs" aria-label="Reel status">{categories.map(item=><button key={item} type="button"
      aria-pressed={category===item} onClick={()=>onChange(item)}>{item}</button>)}</nav>
    <ReelList entries={entries} showDate empty={available?{Draft:'No draft reels',Published:'No verified publications',Scheduled:'No scheduled reels'}[category]:'Reel data unavailable'}/>
    <p className="gaming-meta">Instagram and YouTube delivery disabled</p>
  </section>;
}
