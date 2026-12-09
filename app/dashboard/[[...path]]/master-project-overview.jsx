'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {DesignSurface,Card,Grid,State,Button} from '../ui/primitives';
import {ideaOverview} from '../../../lib/master-project-overview.mjs';
import './master-project-overview.css';
export function IdeaOverview(){return <DesignSurface><Card title="Idea Vault" description="Private research · planned for MD-10"><p>Storage unavailable. No saved research count is reported.</p><ul>{ideaOverview.capabilities.map(item=><li key={item}>{item}</li>)}</ul><p className="su-muted">Future imports: paste conversations, import exports or explicitly provide shared links. Private ChatGPT access is never assumed.</p></Card></DesignSurface>;}
export default function MasterProjectOverview({refresh,onCreate,readOnly}){
 const [data,setData]=useState(null),[error,setError]=useState(false);
 useEffect(()=>{const c=new AbortController();setError(false);adminApi('master-project-overview',{signal:c.signal}).then(v=>{if(!c.signal.aborted)setData(v);}).catch(()=>{if(!c.signal.aborted)setError(true);});return()=>c.abort();},[refresh]);
 return <DesignSurface><section aria-label="Projects overview" className="master-project-overview"><Card title="Projects" description="Published portfolio records and manual GitHub review">
 {error?<State kind="error">Projects overview unavailable. Refresh to retry.</State>:!data?<State kind="loading">Loading project overview…</State>:<>
 <Grid>{[['Portfolio projects',data.published],['Pending approvals',data.drafts?.pending],['Published GitHub drafts',data.drafts?.published],['Rejected GitHub drafts',data.drafts?.rejected]].map(([label,value])=><div key={label}><span>{label}</span><strong className="overview-count">{value??'Unavailable'}</strong></div>)}</Grid>
 <p className="su-muted">Active development and on-hold counts: unavailable without a private project lifecycle model.</p>
 <h3>Recently updated</h3>{data.recent===null?<State kind="error">Recent projects unavailable.</State>:data.recent.length?<ul>{data.recent.map(r=><li key={r.id}><Link href={'/dashboard/projects/'+r.id}>{r.title}</Link> <small>{r.category}</small></li>)}</ul>:<State>No portfolio projects.</State>}
 <h3>Categories</h3>{data.categories===null?<p>Categories unavailable.</p>:<p>{data.categories.map(r=>r.name+' ('+(r.count??'Unavailable')+')').join(' · ')||'No categories.'}</p>}
 </>}
 <div className="overview-shortcuts"><Link href="/dashboard/projects">Manage projects</Link><Link href="/dashboard/projects/github">Review GitHub approvals</Link><Button disabled={readOnly} onClick={onCreate}>Create project</Button></div>
 </Card></section></DesignSurface>;
}
