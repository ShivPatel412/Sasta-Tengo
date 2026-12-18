'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import MasterThemeControl from '../master-theme';
import MasterNotifications from './master-notifications';
import {Bell,Bot,Briefcase,CalendarDays,ChevronLeft,ChevronRight,FileText,FilmStrip,Folder,Layers3,LayoutDashboard,List,LogOut,Search,Workflow,X} from './dashboard-icons';

const groups = [
  ['Today',[['Overview','overview']]],
  ['Calendar',[['Calendar','calendar'],['Appointments','appointments']]],
  ['Workspace',[['Tasks','tasks'],['CRM','crm'],['Contacts','contacts'],['Forms','forms']]],
  ['Portfolio',[['Projects','projects'],['Experience','experiences'],['Project types','types'],['GitHub imports','approvals']]],
  ['Server',[['Server Control','server'],['Desktop Automation','desktop']]],
  ['AI Lab',[['Model Lab','models'],['Knowledge Base','knowledge'],['Prompt Library','prompts']]],
  ['Studio',[['Gaming Studio','funny-reels'],['Gaming V7','gaming-v7']]],
  ['Job Hunter',[['Job Hunter','jobs']]],
  ['Notebook',[['Notebook','ideas']]]
];
const href = route => ({overview:'/dashboard',approvals:'/dashboard/projects/github',types:'/dashboard/projects/types'})[route] ?? '/dashboard/'+route;

const moduleIcons=[LayoutDashboard,CalendarDays,Layers3,Folder,Workflow,Bot,FilmStrip,Briefcase,FileText];
const sidebarPreference='shiv-os-sidebar-collapsed';

function Profile({user,onLogout,onNotifications}) {
  const menu=useRef(null),trigger=useRef(null);
  if(!user)return null;
  const initials=user.name?.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'S';
  return <details ref={menu} className="shiv-profile-menu"
    onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))menu.current.open=false;}}
    onKeyDown={event=>{if(event.key==='Escape'&&menu.current.open){menu.current.open=false;trigger.current.focus();}}}>
    <summary ref={trigger} className="shiv-profile-link" aria-label="My profile" title={user.name||'My profile'}>
      <span className="shiv-initials" aria-hidden="true">{initials}</span>
    </summary>
    <div className="shiv-profile-popover">
      <div className="shiv-profile-identity">
        <span className="shiv-initials" aria-hidden="true">{initials}</span>
        <strong>{user.name||'My profile'}</strong>
      </div>
      <Link href="/dashboard/settings" onClick={()=>{menu.current.open=false;}}>Settings</Link>
      <MasterThemeControl/>
      <button type="button" onClick={()=>{menu.current.open=false;onNotifications();}}><Bell size={16} aria-hidden="true"/> Notifications</button>
      <button className="shiv-profile-signout" type="button" onClick={onLogout}><LogOut size={16} aria-hidden="true"/> Log out</button>
    </div>
  </details>;
}

export default function ShivShell({section,user,onLogout,readOnly,notificationsReady}) {
  const activeGroup=groups.find(([,items])=>items.some(([,route])=>route===section))?.[0];
  const [openGroup,setOpenGroup]=useState(activeGroup);
  const [collapsed,setCollapsed]=useState(false);
  const [pageSearch,setPageSearch]=useState('');
  const searchDialog=useRef(null),searchReturn=useRef(null);
  const matchingPages=groups.flatMap(([module,items])=>items.map(([name,route])=>({module,name,route})))
    .filter(({module,name})=>`${module} ${name}`.toLowerCase().includes(pageSearch.trim().toLowerCase()));
  function openSearch() {
    const dialog=searchDialog.current;
    if(!dialog||dialog.open)return;
    searchReturn.current=document.activeElement;
    setPageSearch('');
    dialog.showModal();
  }
  useEffect(()=>{
    function shortcut(event) {
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
        event.preventDefault();
        openSearch();
      }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
  const mobile=useRef(null),mobileButton=useRef(null),notificationButton=useRef(null);
  useEffect(()=>{
    try{setCollapsed(localStorage.getItem(sidebarPreference)==='true');}catch{}
  },[]);
  function toggle(){
    const next=!collapsed;
    setCollapsed(next);
    try{localStorage.setItem(sidebarPreference,String(next));}catch{}
  }
  function links(surface) {
    return groups.map(([label,items],index)=>{
      const Icon=moduleIcons[index];
      const [,route]=items[0];
      const hasChildren=items.length>1;
      const expanded=hasChildren&&label===openGroup;
      const submenuId=`shiv-${surface}-submenu-${route}`;
      return <div className="shiv-nav-group" key={label}>
        <div className="shiv-nav-row" data-active={label===activeGroup}>
          <Link href={href(route)} title={label} aria-label={label}
            aria-current={!hasChildren&&route===section?'page':undefined} onClick={()=>mobile.current?.close()}>
            <Icon size={19} aria-hidden="true"/><span className="shiv-rail-label">{label}</span>
          </Link>
          {hasChildren&&<button type="button" className="shiv-submenu-toggle"
            aria-controls={submenuId} aria-expanded={expanded} aria-label={`${label} submenu`}
            onClick={()=>setOpenGroup(expanded?null:label)}>
            <ChevronRight size={16} aria-hidden="true"/>
          </button>}
        </div>
        {hasChildren&&<ul id={submenuId} className="shiv-submenu" hidden={!expanded}>
          {items.map(([name,childRoute])=><li key={childRoute}>
            <Link href={href(childRoute)} aria-current={childRoute===section?'page':undefined}
              onClick={()=>mobile.current?.close()}>{name}</Link>
          </li>)}
        </ul>}
      </div>;
    });
  }
  const brand=<Link href="/dashboard" className="shiv-brand" aria-label="Shiv OS home"><span aria-hidden="true">S</span><strong className="shiv-rail-label">Shiv OS</strong></Link>;
  return <>
    <aside className="shiv-sidebar" data-collapsed={collapsed}>
      {brand}
      <button type="button" className="shiv-page-search" aria-label="Search dashboard pages" onClick={openSearch}>
        <Search size={17} aria-hidden="true"/><span className="shiv-rail-label">Find a page</span><kbd className="shiv-rail-label">Ctrl K</kbd>
      </button>
      <nav id="shiv-main-menu" className="shiv-nav" aria-label="Shiv OS modules">{links('desktop')}</nav>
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
        <div className="shiv-actions">
          <button type="button" className="shiv-mobile-search" aria-label="Search dashboard pages" onClick={openSearch}><Search size={18} aria-hidden="true"/></button>
          {notificationsReady&&user&&<MasterNotifications bell buttonRef={notificationButton} readOnly={readOnly}/>}
          {user&&<button type="button" className="shiv-logout" aria-label="Log out" title="Log out" onClick={onLogout}><LogOut size={18} aria-hidden="true"/></button>}
          <Profile user={user} onLogout={onLogout} onNotifications={()=>notificationButton.current?.click()}/>
        </div>
      </div>
    </header>
    <dialog ref={searchDialog} className="shiv-search-dialog" aria-label="Find a dashboard page"
      onClose={()=>searchReturn.current?.focus()}>
      <div className="shiv-mobile-heading">
        <input aria-label="Find a dashboard page" type="search" placeholder="Find a page…" autoFocus
          value={pageSearch} onChange={event=>setPageSearch(event.target.value)}/>
        <button type="button" aria-label="Close page search" onClick={()=>searchDialog.current.close()}><X size={18} aria-hidden="true"/></button>
      </div>
      {matchingPages.length?<ul>{matchingPages.map(({module,name,route})=><li key={route}>
        <Link href={href(route)} onClick={()=>searchDialog.current.close()}><span>{name}</span>{name!==module&&<small>{module}</small>}</Link>
      </li>)}</ul>:<p role="status">No matching pages.</p>}
    </dialog>
    <dialog ref={mobile} className="shiv-mobile-menu" aria-label="Main menu" onClose={()=>mobileButton.current?.focus()}>
      <div className="shiv-mobile-heading">{brand}<button type="button" aria-label="Close main menu" onClick={()=>mobile.current.close()}><X size={20} aria-hidden="true"/></button></div>
      <nav className="shiv-nav" aria-label="Shiv OS mobile modules">{links('mobile')}</nav>
    </dialog>
  </>;
}
