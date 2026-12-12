'use client';
import Link from 'next/link';
import {useEffect,useRef} from 'react';
import {ChevronRight,Plus} from './dashboard-icons';

const groups = [
  ['Today',[['Overview','overview']]],
  ['Calendar',[['Calendar','calendar'],['Appointments','appointments']]],
  ['Workspace',[['Tasks','tasks'],['Projects','projects'],['CRM','crm'],['Contacts','contacts'],['Forms','forms'],['Appointments','appointments']]],
  ['Portfolio',[['Projects','projects'],['Experience','experiences'],['Project types','types'],['GitHub imports','approvals']]],
  ['Money',[['Personal ledger','money'],['Business Hub','business']]],
  ['Automation',[['Automation Center','automations'],['Server Control','server']]],
  ['AI Lab',[['Model Lab','models'],['Knowledge Base','knowledge'],['Prompt Library','prompts']]],
  ['Studio',[['Gaming Studio','funny-reels'],['Gaming V7','gaming-v7']]],
  ['More',[['Job Hunter','jobs'],['Roadmap','roadmap'],['Notebook','ideas'],['Settings','settings']]]
];
const href = route => ({overview:'/dashboard',approvals:'/dashboard/projects/github',types:'/dashboard/projects/types'})[route] ?? '/dashboard/'+route;

export default function ShivShell({section,user,onLogout,onCreate,readOnly,children}) {
  const group = section==='projects'?groups[3]:groups.find(([,items])=>items.some(([,route])=>route===section)) ?? groups[0];
  const mobile=useRef(null),profile=useRef(null);
  useEffect(()=>{
    function escape(event){
      if(event.key!=='Escape')return;
      for(const menu of [mobile.current,profile.current]){
        if(menu?.open){menu.open=false;menu.querySelector('summary').focus();}
      }
    }
    document.addEventListener('keydown',escape);
    return()=>document.removeEventListener('keydown',escape);
  },[]);
  function links(){
    return groups.map(([label,[[,route]]])=><Link key={label} href={href(route)}
      aria-current={label===group[0]?'page':undefined} onClick={()=>{if(mobile.current)mobile.current.open=false;}}>{label}</Link>);
  }
  return <header className="shiv-header">
    <div className="shiv-header-row">
      <Link href="/dashboard" className="shiv-brand"><span aria-hidden="true">S</span> Shiv OS</Link>
      <nav className="shiv-nav" aria-label="Shiv OS modules">{links()}</nav>
      <details className="shiv-mobile" ref={mobile}><summary>{group[0]} <ChevronRight size={14}/></summary>
        <nav aria-label="Shiv OS mobile modules">{links()}</nav>
      </details>
      <div className="shiv-actions">
        {children}
        <Link href="/dashboard/server" className="shiv-server-link" aria-label="Server health"><i aria-hidden="true"/> Server</Link>
        <button type="button" className="shiv-create" aria-label="New project" disabled={readOnly} onClick={onCreate}><Plus size={17} aria-hidden="true"/> <span>New project</span></button>
        {user&&<details className="shiv-profile" ref={profile}><summary aria-label="Account menu">{user.name?.trim().slice(0,2).toUpperCase()||'S'}</summary>
          <div><strong>{user.name}</strong><Link href="/dashboard/settings">Settings</Link><button type="button" onClick={onLogout}>Sign out</button></div>
        </details>}
      </div>
    </div>
    {group[1].length>1&&<nav className="shiv-secondary" aria-label={group[0]+' pages'}>{group[1].map(([label,route])=><Link key={route} href={href(route)} aria-current={route===section?'page':undefined}>{label}</Link>)}</nav>}
  </header>;
}
