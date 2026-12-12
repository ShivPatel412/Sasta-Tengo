'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import MasterThemeControl from '../master-theme';
import MasterNotifications from './master-notifications';
import {Bell,Bot,Briefcase,CalendarDays,ChevronLeft,ChevronRight,FilmStrip,Folder,Layers3,LayoutDashboard,List,LogOut,Workflow,X} from './dashboard-icons';

const groups = [
  ['Today',[['Overview','overview']]],
  ['Calendar',[['Calendar','calendar'],['Appointments','appointments']]],
  ['Workspace',[['Tasks','tasks'],['Projects','projects'],['CRM','crm'],['Contacts','contacts'],['Forms','forms'],['Appointments','appointments']]],
  ['Portfolio',[['Projects','projects'],['Experience','experiences'],['Project types','types'],['GitHub imports','approvals']]],
  ['Server',[['Server Control','server']]],
  ['AI Lab',[['Model Lab','models'],['Knowledge Base','knowledge'],['Prompt Library','prompts']]],
  ['Studio',[['Gaming Studio','funny-reels'],['Gaming V7','gaming-v7']]],
  ['More',[['Job Hunter','jobs'],['Notebook','ideas']]]
];
const href = route => ({overview:'/dashboard',approvals:'/dashboard/projects/github',types:'/dashboard/projects/types'})[route] ?? '/dashboard/'+route;

const moduleIcons=[LayoutDashboard,CalendarDays,Layers3,Folder,Workflow,Bot,FilmStrip,List];
const sidebarPreference='shiv-os-sidebar-collapsed';

function Profile({user,onLogout,onNotifications}) {
  const menu=useRef(null),trigger=useRef(null);
  if(!user)return null;
  const initials=user.name?.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'S';
  return <details ref={menu} className="shiv-profile-menu"
    onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))menu.current.open=false;}}
    onKeyDown={event=>{if(event.key==='Escape'&&menu.current.open){menu.current.open=false;trigger.current.focus();}}}>
    <summary ref={trigger} className="shiv-profile-link" aria-label="My profile">
      <span className="shiv-initials" aria-hidden="true">{initials}</span><strong>{user.name||'My profile'}</strong>
    </summary>
    <div className="shiv-profile-popover">
      <Link href="/dashboard/settings" onClick={()=>{menu.current.open=false;}}>Settings</Link>
      <MasterThemeControl/>
      <button type="button" onClick={()=>{menu.current.open=false;onNotifications();}}><Bell size={16} aria-hidden="true"/> Notifications</button>
      <button type="button" onClick={onLogout}><LogOut size={16} aria-hidden="true"/> Log out</button>
    </div>
  </details>;
}

export default function ShivShell({section,user,onLogout,readOnly,notificationsReady}) {
  const group = section==='projects'?groups[3]:section==='settings'?groups.at(-1):groups.find(([,items])=>items.some(([,route])=>route===section)) ?? groups[0];
  const [collapsed,setCollapsed]=useState(false);
  const mobile=useRef(null),mobileButton=useRef(null),notificationButton=useRef(null);
  useEffect(()=>{
    try{setCollapsed(localStorage.getItem(sidebarPreference)==='true');}catch{}
  },[]);
  function toggle(){
    const next=!collapsed;
    setCollapsed(next);
    try{localStorage.setItem(sidebarPreference,String(next));}catch{}
  }
  function links(){
    return groups.map(([label,[[,route]]],index)=>{
      const Icon=moduleIcons[index]||Briefcase;
      return <Link key={label} href={href(route)} title={label} aria-label={label}
        aria-current={label===group[0]?'page':undefined} onClick={()=>mobile.current?.close()}>
        <Icon size={19} aria-hidden="true"/><span className="shiv-rail-label">{label}</span>
      </Link>;
    });
  }
  const brand=<Link href="/dashboard" className="shiv-brand" aria-label="Shiv OS home"><span aria-hidden="true">S</span><strong className="shiv-rail-label">Shiv OS</strong></Link>;
  return <>
    <aside className="shiv-sidebar" data-collapsed={collapsed}>
      {brand}
      <nav id="shiv-main-menu" className="shiv-nav" aria-label="Shiv OS modules">{links()}</nav>
      <div className="shiv-sidebar-footer">
        <button type="button" className="shiv-sidebar-toggle" aria-expanded={!collapsed} aria-controls="shiv-main-menu"
          aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={toggle}>
          {collapsed?<ChevronRight size={18} aria-hidden="true"/>:<ChevronLeft size={18} aria-hidden="true"/>}<span className="shiv-rail-label">Collapse</span>
        </button>
      </div>
    </aside>
    <header className="shiv-header">
      <div className="shiv-header-row">
        <button ref={mobileButton} className="shiv-mobile-toggle" type="button" aria-label="Open main menu" aria-haspopup="dialog" onClick={()=>mobile.current.showModal()}><List size={21} aria-hidden="true"/></button>
        <nav className="shiv-secondary" aria-label={group[0]+' pages'}>{group[1].map(([label,route])=><Link key={route} href={href(route)} aria-current={route===section?'page':undefined}>{label}</Link>)}</nav>
        <div className="shiv-actions">
          {notificationsReady&&user&&<MasterNotifications bell buttonRef={notificationButton} readOnly={readOnly}/>}
          <Link href="/dashboard/server" className="shiv-server-link" aria-label="Server health"><i aria-hidden="true"/> Server</Link>
          {user&&<button type="button" className="shiv-logout" aria-label="Log out" title="Log out" onClick={onLogout}><LogOut size={18} aria-hidden="true"/></button>}
          <Profile user={user} onLogout={onLogout} onNotifications={()=>notificationButton.current?.click()}/>
        </div>
      </div>
    </header>
    <dialog ref={mobile} className="shiv-mobile-menu" aria-label="Main menu" onClose={()=>mobileButton.current?.focus()}>
      <div className="shiv-mobile-heading">{brand}<button type="button" aria-label="Close main menu" onClick={()=>mobile.current.close()}><X size={20} aria-hidden="true"/></button></div>
      <nav className="shiv-nav" aria-label="Shiv OS mobile modules">{links()}</nav>
    </dialog>
  </>;
}
