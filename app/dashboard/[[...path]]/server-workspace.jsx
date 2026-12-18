
'use client';

import { useEffect, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './server-workspace.css';

const statusLabels = {
  available: 'Available', unavailable: 'Unavailable', running: 'Running', stopped: 'Stopped',
  failed: 'Failed', containers_running: 'Containers running', containers_stopped: 'Containers stopped',
  containers_not_all_running: 'Partially running', reported_online: 'Reported online',
  healthy: 'Healthy', warning: 'Warning', unhealthy: 'Unhealthy', exited: 'Exited'
};
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'medium' });
const REFRESH_INTERVAL_MS = 15000;
const reading = (value, unit = '') => Number.isFinite(value) ? [number.format(value), unit].filter(Boolean).join(' ') : 'Unavailable';
const pct = (used, total) => Number.isFinite(used) && total > 0 && used >= 0 && used <= total ? used / total * 100 : null;
const ratio = (used, total, unit) => pct(used, total) === null ? 'Unavailable' : reading(used, unit) + ' / ' + reading(total, unit);

function Meter({ label, value, detail }) {
  const measured = Number.isFinite(value) && value >= 0 && value <= 100;
  return <div className="server-meter">
    <div><span>{label}</span><strong>{measured ? reading(value, '%') : 'Unavailable'}</strong></div>
    {measured && <progress aria-label={label} value={value} max={100} />}
    {detail && <small>{detail}</small>}
  </div>;
}

function Trend({ label, samples, field }) {
  const values = samples.map(sample => sample[field]);
  if (!values.some(Number.isFinite)) return null;
  return <div className="server-trend">
    <div><span>{label}</span><small>{samples.length === 1 ? 'Collecting samples' : 'Since opening this page'}</small></div>
    <div className="server-trend-bars" role="img" aria-label={label + ', oldest to newest. ' + values.map(value => reading(value, '%')).join(', ')}>
      {samples.map(({ at }, index) => <span key={at} title={time.format(new Date(at)) + ' · ' + reading(values[index], '%')}>
        {Number.isFinite(values[index]) && <i style={{ height: Math.max(2, Math.min(100, values[index])) + '%' }} />}
      </span>)}
    </div>
  </div>;
}

function Facts({ items }) {
  return <dl className="server-facts">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function TelemetryClock({ sampledAt }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    function tick() {
      if (!document.hidden) setNow(Date.now());
    }
    const interval = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const sampled = Date.parse(sampledAt);
  const age = Number.isFinite(sampled) ? Math.max(0, Math.floor((now - sampled) / 1000)) : null;
  const elapsed = age >= 60 ? Math.floor(age / 60) + 'm ' + age % 60 + 's' : age + 's';
  return <>
    <span>Current time <time className="server-clock" dateTime={new Date(now).toISOString()}>{time.format(now)} IST</time></span>
    {age !== null && <span title={time.format(sampled) + ' IST'}>Sample age <strong className="server-clock">{elapsed}</strong></span>}
  </>;
}

export default function ServerWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [history, setHistory] = useState([]);
  const [captureVersion, setCaptureVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [captureMessage, setCaptureMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let polling = false;
    async function load() {
      if (document.hidden || polling) return;
      polling = true;
      try {
        const data = await api('server/overview', { signal: controller.signal });
        if (controller.signal.aborted) return;
        setOverview(data);
        setLoadError('');
        const at = data.collector.updated_at;
        if (data.collector.fresh && Number.isFinite(Date.parse(at))) {
          setHistory(old => old.at(-1)?.at === at ? old : [...old.slice(-23), {
            at, cpu: data.cpu.windows_host_percent, gpu: data.gpu.utilization_percent,
            ram: pct(data.ram.windows_used_mib, data.ram.windows_total_mib)
          }]);
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        polling = false;
      }
    }
    load();
    const interval = setInterval(load, REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [refresh, captureVersion]);

  async function captureNow() {
    if (readOnly || busy) return;
    setBusy(true);
    setCaptureMessage('');
    try {
      const snapshot = await api('server/capture', jsonRequest('POST', {}));
      setCaptureMessage('Health snapshot captured · ' + snapshot.status + ' · ' + snapshot.alerts.length + ' alerts');
      setCaptureVersion(version => version + 1);
    } catch (error) {
      setCaptureMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  if (!overview) return <p role={loadError ? 'alert' : 'status'}>{loadError || 'Loading server telemetry…'}</p>;

  const { cpu, gpu, ram, collector, services, alerts, tunnel, origin_tls: tls } = overview;
  const live = collector.fresh && !loadError;
  return <section className="server-hardware" aria-label="Server Control workspace">
    <header className="server-hardware-toolbar">
      <div>
        <strong className="server-feed" data-live={Boolean(live)}>{live ? 'Collector online' : 'Collector data delayed'}</strong>
        <TelemetryClock sampledAt={collector.updated_at} />
        <span>Read-only monitoring</span>
      </div>
      <button className="button secondary" type="button" disabled={readOnly || busy} onClick={captureNow}>{busy ? 'Capturing…' : 'Capture Health Snapshot'}</button>
    </header>
    {loadError && <p className="feedback error" role="alert">{loadError} · Showing the last response</p>}
    {captureMessage && <p role="status">{captureMessage}</p>}
    <div className="server-hardware-grid">
      <section className="server-card">
        <h3>CPU</h3>
        {cpu.model && <p>{cpu.model}</p>}
        <Meter label="Windows host load" value={cpu.windows_host_percent} />
        <Trend label="Windows CPU trend" samples={history} field="cpu" />
        <Meter label="WSL load" value={cpu.wsl_percent} />
        <Facts items={[
          ['Logical processors', reading(cpu.windows_logical_cores ?? cpu.container_logical_cores)],
          ['Windows clock', reading(cpu.windows_clock_mhz, 'MHz')],
          ['Dashboard process CPU', reading(cpu.process_percent, '%')]
        ]} />
        {cpu.wsl_cores_percent?.some(Number.isFinite) && <details className="server-cores">
          <summary>WSL logical processors</summary>
          <div>{cpu.wsl_cores_percent.map((value, index) => <Meter key={index} label={'CPU ' + index} value={value} />)}</div>
        </details>}
      </section>
      <section className="server-card">
        <h3>GPU</h3>
        {gpu.model && <p>{gpu.model}</p>}
        <Meter label="GPU utilization" value={gpu.utilization_percent} />
        <Trend label="GPU utilization trend" samples={history} field="gpu" />
        <Meter label="VRAM usage" value={pct(gpu.used_mib, gpu.total_mib)} detail={ratio(gpu.used_mib, gpu.total_mib, 'MiB')} />
        <Meter label="Fan speed" value={gpu.fan_percent} />
        <Facts items={[
          ...(gpu.fans?.length ? gpu.fans.map(fan => ['GPU fan ' + fan.number, reading(fan.rpm, 'RPM')]) : [['GPU fan RPM', 'Unavailable']]),
          ['Temperature', reading(gpu.temp_c, '°C')],
          ['Power draw', reading(gpu.power_w, 'W')],
          ['Power limit', reading(gpu.power_limit_w, 'W')],
          ['Graphics clock', reading(gpu.graphics_clock_mhz, 'MHz')],
          ['Memory clock', reading(gpu.memory_clock_mhz, 'MHz')],
          ['Memory controller', reading(gpu.memory_controller_percent, '%')]
        ]} />
      </section>
      <section className="server-card">
        <h3>RAM</h3>
        <Meter label="Windows host memory" value={pct(ram.windows_used_mib, ram.windows_total_mib)} detail={ratio(ram.windows_used_mib, ram.windows_total_mib, 'MiB')} />
        <Trend label="Windows RAM trend" samples={history} field="ram" />
        <Meter label="WSL memory" value={pct(ram.wsl_used_mib, ram.wsl_total_mib)} detail={ratio(ram.wsl_used_mib, ram.wsl_total_mib, 'MiB')} />
        <Facts items={[['Dashboard process memory', reading(Number.isFinite(ram.process_rss_bytes) ? ram.process_rss_bytes / 1048576 : null, 'MiB')]]} />
      </section>
      <section className="server-card">
        <h3>Storage</h3>
        {!overview.storage_fresh && overview.storage_volumes.length > 0 && <p>Last available capacity readings</p>}
        {overview.storage_volumes.some(volume => volume.total_gb > 0) ?
          overview.storage_volumes.filter(volume => volume.total_gb > 0).map(volume => {
            const drive = /^\/mnt\/([a-z])$/.exec(volume.mount);
            const health = statusLabels[volume.health];
            return <div key={volume.mount} className="server-volume">
              <Meter label={drive ? 'Windows drive ' + drive[1].toUpperCase() + ':' : volume.scope + ' · ' + volume.mount}
                value={pct(volume.used_gb, volume.total_gb)}
                detail={ratio(volume.used_gb, volume.total_gb, 'GB') + ' used · ' + reading(volume.free_gb, 'GB') + ' free'} />
              {drive && <small className="server-drive-health" data-health={volume.health || 'unknown'}>
                {live && overview.storage_fresh ? 'Drive health' : 'Last reported drive health'} · <strong>{health || 'Unavailable'}</strong>
              </small>}
            </div>;
          }) :
          <p>Volume readings unavailable</p>}
        <a href="https://cloud.shivpatel.in" target="_blank" rel="noopener noreferrer">Open Nextcloud ↗</a>
      </section>
    </div>
    <details className="server-card server-services">
      <summary>Service health <small>{alerts.length} alerts</small></summary>
      <Facts items={[
        ['Cloudflare Tunnel', statusLabels[tunnel.status] || 'Unknown'],
        ['Origin TLS', tls.verified === true ? 'Verified' : tls.verified === false ? 'Failed' : 'Unknown'],
        ['Certificate validity', reading(tls.days_remaining, 'days remaining')],
        ...services.map(service => [service.name, (statusLabels[service.status] || 'Unknown') + (Number.isFinite(service.latency_ms) ? ' · ' + reading(service.latency_ms, 'ms') : '')])
      ]} />
    </details>
  </section>;
}
