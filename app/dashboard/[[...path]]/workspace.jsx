'use client';
import SalesLeads from './sales-leads';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import dynamic from 'next/dynamic';
import {useDashboardPreferences} from '../preferences';
import {adminApi as api,jsonRequest} from '../../../lib/dashboard-client.mjs';
import {ArrowRight,ArrowUpRight,Briefcase,ChevronRight,FileText,Folder,Inbox,Layers3,LayoutDashboard,LogOut,Plus,RefreshCw,Settings,ShieldCheck,List,X,FilmStrip} from './dashboard-icons';
import {dashboardGroups,draftPayload,sections as websiteSections,textValue} from '../../../lib/dashboard.mjs';
import {Collection,Overview,RecordEditor} from './workspace-panels';
import {appearanceVariables} from '../../../lib/dashboard-appearance.mjs';
import './workspace.css';
import './glass.css';
import './master.css';
import './master-design.css';
import MasterThemeControl from '../master-theme';
import './master-themes.css';
import {AddContactDialog} from './crm-foundation';
import MasterNavigation from './master-navigation';
import CommandPalette from './command-palette';




import MasterNotificationPreferences from './master-notification-preferences';
import MasterNotifications,{MasterNotificationProvider} from './master-notifications';
import MasterOverview,{MasterWidgetSettings} from './master-overview';

import './project-approvals.css';
import './job-hunter.css';

const ManagementPanels=dynamic(()=>import('./management-panels'));
const AppearanceSettings=dynamic(()=>import('./appearance-settings'));
const ProjectApprovals=dynamic(()=>import('./project-approvals'));
const FunnyReelsStudio=dynamic(()=>import('./funny-reels-studio'));
const WorkspaceSettings=dynamic(()=>import('./workspace-settings'));
const JobHunterDashboard=dynamic(()=>import('./job-hunter-dashboard'));
const AppointmentsWorkspace=dynamic(()=>import('./appointments-crm'));
const CrmRemindersPanel=dynamic(()=>import('./crm-automation').then(m=>m.CrmRemindersPanel));
const CrmAdvancedSearchPanel=dynamic(()=>import('./crm-automation').then(m=>m.CrmAdvancedSearchPanel));
const CrmNotificationsPanel=dynamic(()=>import('./crm-automation').then(m=>m.CrmNotificationsPanel));
const CrmWhatsappPanel=dynamic(()=>import('./crm-automation').then(m=>m.CrmWhatsappPanel));
const CrmAnalyticsPanel=dynamic(()=>import('./crm-batch4').then(m=>m.CrmAnalyticsPanel));
const CrmCsvPanel=dynamic(()=>import('./crm-batch4').then(m=>m.CrmCsvPanel));
const TasksWorkspace=dynamic(()=>import('./tasks-workspace'));
const ProjectsWorkspace=dynamic(()=>import('./projects-workspace'));
const ExperienceWorkspace=dynamic(()=>import('./experience-workspace'));
const JobsWorkspace=dynamic(()=>import('./jobs-workspace'));
const MasterSettingsPanel=dynamic(()=>import('./master-settings-panel'));
const IdeaVaultWorkspace=dynamic(()=>import('./ideas-workspace'));
const KnowledgeBaseWorkspace=dynamic(()=>import('./knowledge-workspace'));
const ModelsWorkspace=dynamic(()=>import('./models-workspace'));
const PromptsWorkspace=dynamic(()=>import('./prompts-workspace'));
const BusinessWorkspace=dynamic(()=>import('./business-workspace'));
const RoadmapWorkspace=dynamic(()=>import('./roadmap-workspace'));
const ServerWorkspace=dynamic(()=>import('./server-workspace'));
const AutomationWorkspace=dynamic(()=>import('./automation-workspace'));

const icons={forms:FileText,tasks:Layers3,crm:Inbox,overview:LayoutDashboard,contacts:Inbox,appointments:FileText,projects:Folder,experiences:Briefcase,types:Layers3,settings:Settings,approvals:ShieldCheck,'funny-reels':FilmStrip,'gaming-v7':FilmStrip,jobs:Briefcase,ideas:Layers3,knowledge:FileText,models:Layers3,prompts:FileText,business:Briefcase,roadmap:Layers3,server:Layers3,automations:Settings};
function Login({credentials,setCredentials,busy,error,onSubmit,appearance,master}){
  return <main className={`workspace-login glass-login${master?' master-login':''}`} style={appearanceVariables(appearance)}>
    <section className="login-form-side">
      <form onSubmit={onSubmit}>
        <div className="login-lock"><ShieldCheck size={23} aria-hidden="true"/></div>
        <h1>Sign in</h1>
        <label htmlFor="login-email">Email</label>
        <input id="login-email" type="email" autoComplete="username" required value={credentials.email} onChange={e=>setCredentials({...credentials,email:e.target.value})}/>
        <label htmlFor="login-password">Password</label>
        <input id="login-password" type="password" autoComplete="current-password" required value={credentials.password} onChange={e=>setCredentials({...credentials,password:e.target.value})}/>
        {error&&<p role="alert" className="feedback error">{error}</p>}
        <button className="button primary" disabled={busy}>{busy?'Signing in…':<>Sign in <ArrowRight size={17} aria-hidden="true"/></>}</button>
        <div className="login-links">
          {!master&&<a className="login-back" href="https://dashboard.shivpatel.in">Control room <ArrowUpRight size={14} aria-hidden="true"/></a>}
          <a className="login-back" href={master?'https://shivpatel.in':'/'}>Website <ArrowUpRight size={14} aria-hidden="true"/></a>
        </div>
      </form>
    </section>
  </main>;
}
export default function Dashboard({section,recordId,master=false,local=false}){
  const v7=section==='gaming-v7';
  const funnyReels=section==='funny-reels'||v7;
  const jobs=section==='jobs';
  const management=['crm','forms'].includes(section);
  const tasksWorkspace=section==='tasks';
  const ideasWorkspace=section==='ideas';
  const knowledgeWorkspace=section==='knowledge';
  const modelsWorkspace=section==='models';
  const promptsWorkspace=section==='prompts';
  const businessWorkspace=section==='business';
  const roadmapWorkspace=section==='roadmap';
  const serverWorkspace=section==='server';
  const automationWorkspace=section==='automations';
  const sections=websiteSections;
  const approvals=section==='approvals';
  const router=useRouter();
  const [menuOpen,setMenuOpen]=useState(false),[addingContact,setAddingContact]=useState(false);
  const sidebarRef=useRef(null),menuRef=useRef(null);
  useEffect(()=>{
    if(!master||!menuOpen)return;
    const previous=document.body.style.overflow;document.body.style.overflow='hidden';
    [...sidebarRef.current.querySelectorAll('button,a')].find(el=>el.getClientRects().length>0&&!el.disabled)?.focus();
    function trap(event){
      if(event.key==='Escape'){setMenuOpen(false);return;}
      if(event.key!=='Tab')return;
      const items=[...sidebarRef.current.querySelectorAll('a,button')].filter(el=>!el.disabled&&el.getClientRects().length>0);
      const first=items[0],last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }
    document.addEventListener('keydown',trap);
    return()=>{document.body.style.overflow=previous;document.removeEventListener('keydown',trap);menuRef.current?.focus();};
  },[master,menuOpen]);
  useEffect(()=>{const media=window.matchMedia('(min-width: 901px)');const close=()=>{if(media.matches)setMenuOpen(false);};media.addEventListener('change',close);return()=>media.removeEventListener('change',close);},[]);
  const {appearance,setAppearance,commitAppearance,session,ready,error:preferencesError,refreshSession,clear}=useDashboardPreferences();
  const [rows,setRows]=useState([]),[total,setTotal]=useState(0),[page,setPage]=useState(1);
  const [draft,setDraft]=useState(null),[detail,setDetail]=useState(null),[editorSection,setEditorSection]=useState(null),[dirty,setDirty]=useState(false),[categories,setCategories]=useState([]);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const [stats,setStats]=useState(null),[refresh,setRefresh]=useState(0);
  const [search,setSearch]=useState(''),[searchInput,setSearchInput]=useState(''),[filter,setFilter]=useState(''),[kind,setKind]=useState('');
  useEffect(()=>{if(section==='appointments'&&new URLSearchParams(location.search).get('kind')==='bookings')setKind('bookings');},[section]);
  const [credentials,setCredentials]=useState({email:'',password:''});
  const readOnly=!ready||session.readOnly;
  const activeError=error||preferencesError;
  useEffect(()=>{
    if(section==='login'||!sections[section])return;
    if(section==='settings'||approvals||funnyReels||jobs||management||tasksWorkspace||ideasWorkspace||knowledgeWorkspace||modelsWorkspace||promptsWorkspace||businessWorkspace||roadmapWorkspace||serverWorkspace||automationWorkspace){setLoaded(true);return;}
    let active=true;setLoaded(false);setError('');
    (async()=>{
      try{
        const path=section==='overview'?'stats':`${section}${recordId?'/'+recordId:''}?page=${page}&search=${encodeURIComponent(search)}&filter=${encodeURIComponent(filter)}&kind=${encodeURIComponent(kind)}`;
        const [data,types]=await Promise.all([api(path),section==='projects'?api('categories'):Promise.resolve(null)]);
        if(!active)return;
        if(section==='overview')setStats(data);
        else{
          setRows(data.data);setTotal(Number(data.count));
          if(recordId){setDetail(data.data[0]);setDraft(data.data[0]);setEditorSection(section);setDirty(false);}
          if(types)setCategories(types);
        }
      }catch(e){if(active)setError(e.message);}
      finally{if(active)setLoaded(true);}
    })();
    return()=>{active=false;};
  },[section,recordId,page,refresh,search,filter,kind,approvals,funnyReels,jobs,management,tasksWorkspace,ideasWorkspace,knowledgeWorkspace,modelsWorkspace,promptsWorkspace,businessWorkspace,roadmapWorkspace,serverWorkspace,automationWorkspace]);
  async function login(event){event.preventDefault();setBusy(true);setError('');try{await api('login',jsonRequest('POST',credentials));window.location.assign('/dashboard');}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function startNew(target=section){
    setError('');setNotice('');setBusy(true);
    try{
      const types=target==='projects'?(section==='projects'||categories.length?categories:await api('categories')):categories;if(target==='projects')setCategories(types);
      setDetail(null);setEditorSection(target);setDirty(false);
      setDraft({order:0,is_read:false,lead_status:'new',is_featured:false,is_current:false,category:types[0]?.category||''});
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function openRecord(row){setError('');setNotice('');setEditorSection(section);setDetail(row);setDraft({...row});setDirty(false);}
  function onField(key,value){setDirty(true);setDraft(current=>({...current,[key]:value,...(key==='is_current'&&value?{end_date:null}:{})}));}
  async function importProject(url){
    if((draft.title||draft.description)&&!window.confirm('Replace this draft’s title, description, technologies, GitHub link, live link and cover with the GitHub details? Other fields will be kept.'))return;
    setBusy(true);setError('');setNotice('');
    try{
      const data=await api('github-import',jsonRequest('POST',{url}));
      setDraft(current=>({...current,...data.project}));setDirty(true);
      setNotice(['GitHub details imported. Check the project type and details, then save to publish.',...data.warnings].join(' '));
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function closeEditor(){
    if(busy)return;
    if(dirty&&!window.confirm('Discard the unsaved changes in this editor?'))return;
    setDraft(null);setDetail(null);setEditorSection(null);setDirty(false);setError('');
    if(recordId)router.push(`/dashboard/${section}`);
  }
  async function save(event){
    event.preventDefault();if(readOnly){setError('Saving is disabled in review mode.');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const id=draft.id,target=editorSection;
      await api(target+(id?'/'+id:''),jsonRequest(id?'PUT':'POST',draftPayload(target,draft)));
      setDraft(null);setDetail(null);setEditorSection(null);setDirty(false);setNotice('Saved successfully. Your website will use the updated details.');
      if(recordId)router.push(`/dashboard/${section}`);else setRefresh(n=>n+1);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function saveAppearance(event){
    event.preventDefault();if(readOnly)return;
    setBusy(true);setError('');setNotice('');
    try{const saved=await api('appearance',jsonRequest('PUT',appearance));commitAppearance(saved);setNotice('Appearance saved.');}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function remove(row){
    if(readOnly||!window.confirm(`Delete “${row.title||row.name||row.email||'this record'}”? Saved image files will be retained.`))return;
    setBusy(true);setError('');
    try{await api(`${section}/${row.id}`,{method:'DELETE'});setRefresh(n=>n+1);setNotice('Record deleted.');}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function upload(event,key,multiple){
    const files=Array.from(event.target.files||[]);if(!files.length||readOnly)return;
    setBusy(true);setError('');
    try{
      const urls=[];
      for(const file of files){
        if(file.size>4000000)throw new Error('Choose images under 4 MB each.');
        const response=await fetch('/api/admin/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
        const data=await response.json();if(!response.ok)throw new Error(data.message||'Image upload failed.');urls.push(data.url);
      }
      setDraft(current=>({...current,[key]:multiple?[textValue(current[key]),...urls].filter(Boolean).join('\n'):urls[0]}));setDirty(true);setNotice('Image uploaded. Save the entry to attach it to your website.');
    }catch(e){setError(e.message);}finally{setBusy(false);event.target.value='';}
  }
  async function newType(name){
    if(readOnly)return false;
    setBusy(true);setError('');
    try{await api('types',jsonRequest('POST',{name}));const types=await api('categories');setCategories(types);onField('category',types.find(t=>t.name===name)?.category||name);return true;}catch(e){setError(e.message);return false;}finally{setBusy(false);}
  }
  if(section==='login')return <Login credentials={credentials} setCredentials={setCredentials} busy={busy} error={error} onSubmit={login} appearance={appearance} master={master}/>;
  if(!sections[section])return <main className="workspace-not-found" style={appearanceVariables(appearance)}><h1>Page not found</h1><Link href="/dashboard">Back to workspace</Link></main>;
  const projectSection=['projects','types','approvals'].includes(section);
  const title=sections[section].label;
  const addTarget=section==='overview'?'projects':section;
  const addLabel={projects:'Add project',experiences:'Add experience',types:'Add type'}[addTarget];
  return <MasterNotificationProvider enabled={master&&ready&&Boolean(session.user)} refresh={refresh}><div className={`workspace glass-workspace${master?' master-workspace'+(menuOpen?' menu-open':''):''}${jobs?' jobs-workspace':''}`} style={appearanceVariables(appearance)}>{master&&<a className="master-skip" href="#workspace-content">Skip to content</a>}<aside id="master-sidebar" ref={sidebarRef} className="workspace-sidebar" role={menuOpen?'dialog':undefined} aria-modal={menuOpen?true:undefined} aria-label="Workspace navigation">{master&&<button className="master-menu-close" aria-label="Close navigation" onClick={()=>setMenuOpen(false)}><X size={24}/></button>}<Link className="workspace-brand" href="/dashboard"><span className="brand-monogram">s<span/></span><span>SHIV</span></Link>{master?<MasterNavigation section={section} onNavigate={()=>setMenuOpen(false)}/>:(<nav aria-label="Dashboard" onClick={event=>{if(event.target.closest('a'))setMenuOpen(false);}}>{dashboardGroups.map(([group,keys])=><div className="master-nav-group" key={group}>{group&&<span className="sidebar-label caption-3">{group}</span>}{keys.map(key=>{const Icon=icons[key];const active=section===key||(key==='projects'&&projectSection)||(key==='forms'&&['crm','contacts','appointments'].includes(section));return <Link href={key==='overview'?'/dashboard':'/dashboard/'+key} key={key} aria-current={active?'page':undefined}><Icon size={master?20:18} aria-hidden="true"/><span>{sections[key].label}</span></Link>;})}</div>)}<div className="master-nav-group"><Link href="/dashboard/settings" aria-current={section==='settings'?'page':undefined}><Settings size={20} aria-hidden="true"/><span>Settings</span></Link></div></nav>)}<div className="sidebar-bottom">{master&&<a className="sidebar-website" href="https://shivpatel.in" target="_blank" rel="noopener noreferrer">Website <ArrowUpRight size={15} aria-hidden="true"/></a>}<div className="owner-card"><span className="owner-avatar">SP</span><div><strong>{session.user?.name||'Shiv Patel'}</strong></div><button title="Sign out" aria-label="Sign out" onClick={async()=>{try{await api('logout',{method:'POST'});clear();window.location.assign('/dashboard/login');}catch(e){setError(e.message);}}}><LogOut size={17}/></button></div></div></aside>
    <div className="workspace-body" inert={master&&menuOpen?true:undefined}>
    <div className="workspace-topbar">
      <div>
        {master?<button className="master-menu-toggle" ref={menuRef} aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="master-sidebar" onClick={()=>setMenuOpen(true)}><List size={24}/></button>:<><span>Workspace</span><ChevronRight size={13}/></>}
        {!master&&<strong>{title}</strong>}
      </div>
      <div className="workspace-topbar-actions">{master&&<MasterThemeControl/>}{master&&ready&&session.user&&<MasterNotifications bell refresh={refresh} readOnly={readOnly}/>} {master&&<CommandPalette enabled={ready&&Boolean(session.user)&&!menuOpen&&!draft}/>}
        {!master&&<nav className="dashboard-switcher" aria-label="Dashboard switcher"><a href="https://dashboard.shivpatel.in">Control room</a><Link href="/dashboard" aria-current="page">Dashboard</Link></nav>}
        <a className="website-preview-link" href={master?'https://shivpatel.in':'/'} target="_blank" rel="noopener noreferrer">Website <ArrowUpRight size={14} aria-hidden="true"/></a>
      </div>
    </div>
    <main className="workspace-main" id="workspace-content" tabIndex={-1}>
      {!jobs&&<header className="workspace-heading">
        <h1>{title}</h1>
        {!funnyReels&&!management&&!approvals&&!tasksWorkspace&&!ideasWorkspace&&!knowledgeWorkspace&&!modelsWorkspace&&!promptsWorkspace&&!businessWorkspace&&!roadmapWorkspace&&!serverWorkspace&&!automationWorkspace&&<div className="heading-actions">
          <button className="button secondary" aria-label="Refresh workspace" disabled={!loaded||!ready||busy} onClick={()=>{refreshSession();setRefresh(n=>n+1);}}><RefreshCw size={15} className={!loaded?'spinning':''} aria-hidden="true"/><span>Refresh</span></button>
          {section==='contacts'&&!recordId&&<button className="button primary" disabled={readOnly} onClick={()=>setAddingContact(true)}>Add contact</button>}
          {addLabel&&<button className="button primary" disabled={!loaded||!ready||busy} onClick={()=>startNew(addTarget)}><Plus size={17} aria-hidden="true"/>{addLabel}</button>}
        </div>}
      </header>}
      {master&&process.env.NODE_ENV==='development'&&!readOnly&&loaded&&ready&&<div className="review-banner"><ShieldCheck size={18} aria-hidden="true"/><strong>Edits apply to the local copy.</strong></div>}
      {readOnly&&loaded&&ready&&<div className="review-banner"><ShieldCheck size={18} aria-hidden="true"/><strong>Review mode · Editing disabled</strong></div>}
      {activeError&&!draft&&<p className="feedback error" role="alert">{activeError}</p>}{notice&&!draft&&<p className="feedback notice" role="status">{notice}</p>}
      {(!loaded||!ready)&&<div className="workspace-loading" role="status" aria-busy="true"><div className="master-loading-bars" aria-hidden="true"><i/><i/><i/></div><span>Loading…</span></div>}
      {loaded&&ready&&projectSection&&<nav className="project-section-tabs" aria-label="Project sections"><Link href="/dashboard/projects" aria-current={section==='projects'?'page':undefined}>Projects</Link><Link href="/dashboard/projects/types" aria-current={section==='types'?'page':undefined}>Types</Link><Link href="/dashboard/projects/github" aria-current={section==='approvals'?'page':undefined}>GitHub Sync</Link></nav>}
      {master&&ready&&session.user&&section==='overview'&&<MasterOverview refresh={refresh} onCreate={()=>startNew('projects')} readOnly={readOnly} stats={stats}/>}
      {!master&&loaded&&ready&&section==='overview'&&stats&&<Overview stats={stats}/>}
      {master&&loaded&&ready&&section==='settings'&&<><MasterWidgetSettings/><MasterNotificationPreferences readOnly={readOnly}/></>}
      {loaded&&ready&&session.user&&!recordId&&['forms','crm'].includes(section)&&<SalesLeads refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&!recordId&&section==='crm'&&<>
        <CrmRemindersPanel refresh={refresh} readOnly={readOnly}/>
        <CrmAdvancedSearchPanel refresh={refresh}/>
        <CrmAnalyticsPanel refresh={refresh}/>
        <CrmCsvPanel readOnly={readOnly} onImported={()=>setRefresh(n=>n+1)}/>
        <CrmNotificationsPanel refresh={refresh}/>
        <CrmWhatsappPanel refresh={refresh} readOnly={readOnly}/>
      </>}
      {loaded&&ready&&session.user&&!recordId&&section==='appointments'&&<AppointmentsWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&management&&<ManagementPanels source={section==='forms'?(recordId||''):undefined} section={section} readOnly={readOnly} refresh={refresh}/>}
      {loaded&&ready&&session.user&&tasksWorkspace&&<TasksWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&ideasWorkspace&&<IdeaVaultWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&knowledgeWorkspace&&<KnowledgeBaseWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&modelsWorkspace&&<ModelsWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&promptsWorkspace&&<PromptsWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&businessWorkspace&&<BusinessWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&roadmapWorkspace&&<RoadmapWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&serverWorkspace&&<ServerWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&automationWorkspace&&<AutomationWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&section==='projects'&&!recordId&&<ProjectsWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&session.user&&section==='experiences'&&!recordId&&<ExperienceWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&funnyReels&&<FunnyReelsStudio v7={v7} readOnly={readOnly} intakeReadOnly={readOnly&&!session.gamingIntakeEnabled}/>}
      {loaded&&ready&&jobs&&!recordId&&session.user&&<JobsWorkspace refresh={refresh} readOnly={readOnly}/>}
      {loaded&&ready&&jobs&&<JobHunterDashboard readOnly={readOnly} refresh={refresh} jobId={recordId} user={session.user}/>}
      {loaded&&ready&&approvals&&<ProjectApprovals readOnly={readOnly} local={local}/>}
      {loaded&&ready&&section==='settings'&&session.user&&<><MasterSettingsPanel refresh={refresh} readOnly={readOnly}/><WorkspaceSettings user={session.user} readOnly={readOnly}/></>}
      {loaded&&ready&&section==='settings'&&<AppearanceSettings value={appearance} onChange={value=>{setAppearance(value);setNotice('');setError('');}} onSave={saveAppearance} busy={busy} readOnly={readOnly}/>}

      {loaded&&ready&&section!=='overview'&&section!=='settings'&&section!=='appointments'&&!approvals&&!funnyReels&&!jobs&&!management&&!tasksWorkspace&&!ideasWorkspace&&!knowledgeWorkspace&&!modelsWorkspace&&!promptsWorkspace&&!businessWorkspace&&!roadmapWorkspace&&!serverWorkspace&&!automationWorkspace&&(!error||rows.length>0)&&<Collection section={section} rows={rows} total={total} page={page} setPage={setPage} searchInput={searchInput} setSearchInput={setSearchInput} onSearch={e=>{e.preventDefault();setPage(1);setSearch(searchInput.trim());}} filter={filter} setFilter={value=>{setPage(1);setFilter(value);}} kind={kind} setKind={value=>{setPage(1);setKind(value);}} loaded={loaded} busy={busy} readOnly={readOnly} onOpen={openRecord} onDelete={remove}/>}
      {loaded&&ready&&section==='appointments'&&recordId&&!error&&rows.length>0&&<Collection section={section} rows={rows} total={total} page={page} setPage={setPage} searchInput={searchInput} setSearchInput={setSearchInput} onSearch={e=>{e.preventDefault();setPage(1);setSearch(searchInput.trim());}} filter={filter} setFilter={value=>{setPage(1);setFilter(value);}} kind={kind} setKind={value=>{setPage(1);setKind(value);}} loaded={loaded} busy={busy} readOnly={readOnly} onOpen={openRecord} onDelete={remove}/>}
    </main></div>
    {addingContact&&<AddContactDialog onClose={()=>setAddingContact(false)} onSaved={({id})=>{setAddingContact(false);router.push('/dashboard/contacts/'+id);}}/>}
    {draft&&editorSection&&<RecordEditor key={editorSection+(draft.id||'new')} section={editorSection} draft={draft} detail={detail} onField={onField} onSave={save} onClose={closeEditor} onUpload={upload} onNewType={newType} onImport={importProject} categories={categories} readOnly={readOnly} onProfileSaved={()=>{setDraft(null);setRefresh(n=>n+1);}} uploadsEnabled={session.uploadsEnabled} busy={busy} error={error} notice={notice} dirty={dirty}/>}
  </div></MasterNotificationProvider>;
}
