import { readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { storedSnapshot, cleanSnapshot } from './control-feed.mjs';
import { HttpError } from './db.mjs';
import { isLocalMaster, isMasterDashboard } from './master-dashboard.mjs';

const execute = promisify(execFile);
let pendingCollection;
async function collectOnDemand(env) {
  if (!pendingCollection) {
    const directory = dirname(env.CONTROL_ROOM_SNAPSHOT_PATH);
    pendingCollection = execute('/usr/bin/flock', ['-x', '-w', '20', directory+'/collection.lock',
      '/usr/bin/python3', '-B', '/opt/shiv-control/collector.py'], {
      env: {...process.env, SHIV_STATE: directory}, timeout: 25000, maxBuffer: 64000
    }).finally(() => { pendingCollection = undefined; });
  }
  try { await pendingCollection; }
  catch { throw new HttpError(503, 'Status collection failed. Click Refresh status to retry.'); }
}

export function requireMaster(){if(!isMasterDashboard())throw new HttpError(404,'Not found.');}
export function requireLocalMaster(){if(!isLocalMaster())throw new HttpError(404,'Not found.');}
export async function controlSnapshot(env=process.env,read,info){
  if(env.CONTROL_ROOM_MANUAL_REFRESH==='1'){
    if(!env.CONTROL_ROOM_SNAPSHOT_PATH)throw new HttpError(503,'Manual status collection is not configured.');
    await collectOnDemand(env);
  }
  if(env.SHIV_FALLBACK_COLLECTOR!=='1'&&!isLocalMaster(env)&&isMasterDashboard(env))return storedSnapshot();
  const file=env.CONTROL_ROOM_SNAPSHOT_PATH||resolve('.local/control-room/snapshot.json');
  try{
    const metadata=info?await info(file):await stat(/*turbopackIgnore: true*/ file);
    if(metadata.size>2_000_000)throw new Error('Too large');
    const data=JSON.parse(read?await read(file,'utf8'):await readFile(/*turbopackIgnore: true*/ file,'utf8'));
    if(!Number.isFinite(Date.parse(data.updated_at))||!Array.isArray(data.n8n?.workflows))throw new Error('Invalid snapshot');
    // The collector already exports metadata only; do not return arbitrary state/config files.
    return cleanSnapshot(data);
  }catch{throw new HttpError(503,'The control-room collector is not connected to this local dashboard yet. Website tools still use your existing account.');}
}
