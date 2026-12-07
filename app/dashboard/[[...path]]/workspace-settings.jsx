'use client';

import {useEffect,useState} from 'react';
import {adminApi} from '../../../lib/dashboard-client.mjs';

export default function WorkspaceSettings({user,readOnly}) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    adminApi('workspace-settings',{signal:controller.signal}).then(setData).catch(failure=>{
      if(!controller.signal.aborted)setError(failure.message);
    });
    return ()=>controller.abort();
  },[]);
  const configured=value=>value?'Configured':'Not configured';
  const current=value=>value?'Current':'Unavailable';
  return <>
    <section className="workspace-panel">
      <div className="panel-heading"><h2>Account and access</h2></div>
      <dl className="detail-grid">
        <div><dt>Signed in as</dt><dd>{user.name}</dd></div>
        <div><dt>Account email</dt><dd>{user.email}</dd></div>
        <div><dt>Workspace mode</dt><dd>{readOnly?'Review only':'Editing enabled'}</dd></div>
      </dl>
    </section>
    <section className="workspace-panel">
      <div className="panel-heading"><h2>System health and integrations</h2></div>
      {error?<p role="alert">{error}</p>:!data?<p role="status">Loading status…</p>:
        <dl className="detail-grid">
          <div><dt>Database</dt><dd>{data.database?'Connected':'Unavailable'}</dd></div>
          <div><dt>n8n telemetry</dt><dd>{current(data.n8nTelemetry)}</dd></div>
          <div><dt>Docker telemetry</dt><dd>{current(data.dockerTelemetry)}</dd></div>
          <div><dt>GitHub project synchronization</dt><dd>{configured(data.integrations.github)}</dd></div>
          <div><dt>Gaming worker</dt><dd>{configured(data.integrations.gaming)}</dd></div>
          <div><dt>Job Hunter</dt><dd>{configured(data.integrations.jobHunter)}</dd></div>
          <div><dt>Mail delivery</dt><dd>{data.integrations.mail}</dd></div>
        </dl>}
      <p>Integration credentials are managed in the deployment configuration.</p>
    </section>
  </>;
}
