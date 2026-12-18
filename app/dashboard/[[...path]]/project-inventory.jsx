'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {adminApi as api} from '../../../lib/dashboard-client.mjs';
import './portfolio-inventory.css';

const labels={
  websiteProjects:'Website projects',
  githubRepos:'Public GitHub repos',
  added:'GitHub repos added',
  pending:'Pending to add',
  withDraft:'Pending with a draft',
  withoutDraft:'Pending without an active draft'
};

export function useProjectInventory(refresh=0){
  const [inventory,setInventory]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);
    setError('');
    api('project-inventory',{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted)setInventory(result);
    }).catch(error=>{
      if(!controller.signal.aborted)setError(error.message);
    }).finally(()=>{
      if(!controller.signal.aborted)setLoading(false);
    });
    return ()=>controller.abort();
  },[refresh]);
  return {inventory,loading,error};
}

export function InventoryMetrics({inventory,loading,keys=Object.keys(labels)}){
  return <dl className="portfolio-inventory-metrics" aria-label="Project and GitHub totals" aria-busy={loading}>
    {keys.map(key=><div key={key}><dt>{labels[key]}</dt><dd>{inventory?.metrics[key]??'—'}</dd></div>)}
  </dl>;
}

export function ProjectMetrics({refresh}){
  const {inventory,loading,error}=useProjectInventory(refresh);
  return <div className="portfolio-inventory-summary">
    <InventoryMetrics inventory={inventory} loading={loading}/>
    {loading&&!inventory&&<p role="status">Loading GitHub totals…</p>}
    {(error||inventory?.githubError)&&<p role="status">{error||inventory.githubError}</p>}
    <Link className="text-link" href="/dashboard/projects/github">View pending GitHub projects</Link>
  </div>;
}
