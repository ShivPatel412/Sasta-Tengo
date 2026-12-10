'use client';
import {useState,useId,useEffect} from 'react';
import Link from 'next/link';
import {moduleNavigation,activeMasterRoute} from '../../../lib/master-module-registry.mjs';
import {LayoutDashboard,FileText,Layers3,Folder,Briefcase,FilmStrip,Settings,ChevronRight,Inbox} from './dashboard-icons';
import './master-navigation.css';
const icons={overview:LayoutDashboard,forms:Inbox,tasks:Layers3,projects:Folder,experiences:Briefcase,'funny-reels':FilmStrip,'gaming-v7':FilmStrip,jobs:Briefcase,settings:Settings,ideas:Layers3,knowledge:FileText,models:Layers3,business:Briefcase,roadmap:Layers3,prompts:FileText,server:Layers3,automations:Settings};
const groups=moduleNavigation();
const storageKey='shiv-master-nav-collapsed-v1';
export default function MasterNavigation({section,onNavigate}){
 const active=activeMasterRoute(section),prefix=useId();
 const [collapsed,setCollapsed]=useState({});
 useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(storageKey)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))setCollapsed(Object.fromEntries(groups.map(g=>[g.label,saved[g.label]===true&&!g.modules.some(m=>m.route===active)])));}catch{}},[active]);
 function toggle(label){setCollapsed(previous=>{const next={...previous,[label]:!previous[label]};try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{}return next;});}
 return <nav aria-label="Master dashboard" className="master-module-nav">{groups.map((group,index)=>{
  const id=prefix+'-group-'+index,open=!collapsed[group.label];
  return <div className="master-nav-group" key={group.label}>
   <button type="button" className="master-group-toggle" aria-expanded={open} aria-controls={id} onClick={()=>toggle(group.label)}><span>{group.label}</span><ChevronRight size={14} aria-hidden="true"/></button>
   <div id={id} hidden={!open}>{group.modules.map(module=>{
    const Icon=icons[module.route]||Layers3;
    return module.href?<Link key={module.id} href={module.href} aria-current={active===module.route?'page':undefined} onClick={onNavigate}><Icon size={18} aria-hidden="true"/><span>{module.label}</span></Link>:<div key={module.id} className="master-module-planned" aria-disabled="true"><Icon size={18} aria-hidden="true"/><span>{module.label}</span><small>Planned</small></div>;
   })}</div>
  </div>;
 })}</nav>;
}
