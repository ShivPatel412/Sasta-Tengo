const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
function capacity(used,total){used=finite(used);total=finite(total);return used!==null&&total>0&&used<=total?{used,total,percent:Math.round(used/total*100)}:null;}
const state=s=>['healthy','degraded','unhealthy','available','unavailable','running','reported_online'].includes(s)?s:'unknown';
export function masterHealthView(data,now=Date.now()){
 const stamp=Date.parse(data?.checked_at),fresh=Number.isFinite(stamp)&&stamp<=now+30000&&now-stamp<120000;
 const source=fresh?data:null,r=source?.resources;
 const total=finite(r?.memory?.reported_os_total),free=finite(r?.memory?.reported_os_free);
 const diskTotal=finite(source?.storage?.total_bytes),diskFree=finite(source?.storage?.free_bytes);
 const gpu=source?.collector?.fresh&&source.collector.gpu?.available===true?source.collector.gpu:null;
 return {fresh,checkedAt:fresh?source.checked_at:null,status:state(source?.status),
 cpu:finite(r?.cpu?.process_percent),processMemory:finite(r?.memory?.process?.rss),
 memory:total!==null&&free!==null?capacity(total-free,total):null,
 storage:diskTotal!==null&&diskFree!==null?capacity(diskTotal-diskFree,diskTotal):null,
 gpu:capacity(gpu?.used_mib,gpu?.total_mib),
 services:[{label:'Application',status:state(source?.application?.status)},{label:'MySQL',status:state(source?.database?.status)},{label:'Media storage',status:state(source?.storage?.status)},{label:'n8n collector',status:state(source?.collector?.n8n?.status)},{label:'Docker containers',status:'unknown'}],
 alerts:Array.isArray(source?.alerts)?source.alerts.filter(a=>['DATABASE_UNAVAILABLE','STORAGE_UNAVAILABLE','LOW_DISK_SPACE','COLLECTOR_STALE','AUTOMATION_REVIEW_REQUIRED','API_ERROR_RATE'].includes(a)):[]};
}
