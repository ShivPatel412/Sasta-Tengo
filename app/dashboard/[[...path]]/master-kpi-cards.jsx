'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import {gamingKpi} from '../../../lib/master-kpis.mjs';
import {DesignSurface,Card,Grid,Status,State} from '../ui/primitives';
export default function MasterKpiCards({refresh}){
 const [data,setData]=useState(null),[gaming,setGaming]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();setBusy(true);setError(false);setData(null);setGaming(null);
  const options={signal:controller.signal};
  Promise.allSettled([adminApi('master-kpis',options),adminApi('gaming-status',options)]).then(([a,b])=>{
   if(controller.signal.aborted)return;
   if(a.status==='fulfilled')setData(a.value);else setError(true);
   setGaming(gamingKpi(b.status==='fulfilled'?b.value:null));setBusy(false);
  });
  return()=>controller.abort();
 },[refresh]);
 const metrics=[...(data?.metrics||[]),...(gaming?[gaming]:[])];
 return <DesignSurface><section aria-label="Master overview statistics" style={{marginBottom:24}}>
 {busy?<State kind="loading">Loading workspace statistics...</State>:<>
 {error&&<State kind="error">Workspace counts could not be loaded. Refresh to try again.</State>}
 <Grid>{metrics.map(m=><Card key={m.id} title={m.label} description={m.note}>
 <p style={{fontSize:30,fontWeight:600,margin:'8px 0',fontVariantNumeric:'tabular-nums'}}>{m.value===null?'—':new Intl.NumberFormat('en-IN').format(m.value)}</p>
 {m.state!=='available'&&<Status tone="neutral">{m.state==='planned'?'Planned':'Unavailable'}</Status>}
 {m.href&&<p><Link href={m.href}>View details</Link></p>}
 </Card>)}</Grid>
 {data?.updatedAt&&<p className="su-muted">Counts fetched: {new Date(data.updatedAt).toLocaleString('en-IN')}</p>}
 </>}
 </section></DesignSurface>;
}
