import './workspace-panels.css';

const number = new Intl.NumberFormat('en-IN',{maximumFractionDigits:1});
const gb = value => Number.isFinite(value)&&value>=0?`${number.format(value)} GB`:'Unavailable';

export default function StorageWorkspace({volumes,fresh}) {
  return <section className="sw-usage" aria-label="Storage and files">
    <div className="sw-panel sw-usage-toolbar">
      <div><h3>Storage and files</h3><p>{fresh?'Volumes reported by the collector.':'Showing the last available collector snapshot.'}</p></div>
      <a className="button primary" href="https://cloud.shivpatel.in" target="_blank" rel="noopener noreferrer">Open Nextcloud</a>
    </div>
    {volumes.length===0?<p className="sw-panel">No filesystem volumes have been reported.</p>:
      <div className="sw-stat-grid">{volumes.map((volume,index)=>{
        const {used_gb:used,total_gb:total,free_gb:free}=volume;
        const measured=Number.isFinite(used)&&Number.isFinite(total)&&total>0&&used>=0&&used<=total;
        return <section className="sw-panel sw-stat" key={`${volume.mount}-${index}`}>
          <h4>{volume.mount}</h4>
          <strong>{gb(used)}</strong>
          <span>Used of {gb(total)}</span>
          {measured&&<progress aria-label={`${volume.mount} used storage`} value={used} max={total}/>}
          <div className="sw-meter-label"><span>{gb(free)} free</span>{measured&&<strong>{Math.round(used/total*100)}%</strong>}</div>
        </section>;
      })}</div>}
  </section>;
}
