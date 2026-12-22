import {constants} from 'node:fs';
import {open,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {z} from 'zod';
import {HttpError} from './db.mjs';

const uuid=z.uuid().transform(value=>value.toLowerCase());
export const powerRequestSchema=z.object({request_id:uuid,action:z.enum(['restart','shutdown']),confirmed:z.literal(true)}).strict();
const limit=4096;
const states=new Set(['accepted','failed','expired','uncertain','simulated']);
const configured=env=>env.PC_POWER_ENABLED==='1'&&env.PC_POWER_QUEUE_DIR==='/run/shiv-pc-power';
const filename=(root,id,suffix)=>join(root,`${uuid.parse(id)}.${suffix}.json`);

async function readJSON(file){
  let handle;
  try{
    handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
    const info=await handle.stat();
    if(!info.isFile()||info.size>limit)throw new Error('Invalid power record');
    return JSON.parse(await handle.readFile('utf8'));
  }finally{await handle?.close();}
}

export async function powerCapabilities({env=process.env,root=env.PC_POWER_QUEUE_DIR,now=Date.now()}={}){
  const unavailable={enabled:false,restart:false,shutdown:false,checked_at:null,message:'Windows power connection is not configured.'};
  if(!configured(env))return unavailable;
  try{
    const heartbeat=await readJSON(join(root,'heartbeat.json'));
    const at=Date.parse(heartbeat.checked_at),age=now-at;
    const ready=heartbeat.version===1&&heartbeat.ready===true&&heartbeat.mode==='live'&&Number.isFinite(age)&&age>=-5000&&age<15000;
    return {enabled:ready,restart:ready,shutdown:ready,checked_at:Number.isFinite(at)?heartbeat.checked_at:null,
      message:ready?'Windows power connection is ready.':heartbeat.mode==='dry-run'?'Windows power connection is in dry-run mode.':'Windows power connection is not reporting ready.'};
  }catch{return {...unavailable,message:'Windows power connection is not reporting ready.'};}
}

export async function powerRequestStatus(owner,id,{root,now=Date.now()}={}){
  id=uuid.parse(id);
  const request=await readJSON(filename(root,id,'request')).catch(()=>null);
  if(!request||request.id!==id||String(request.owner_id)!==String(owner))throw new HttpError(404,'Power request not found.');
  let state='queued';
  try{
    const result=await readJSON(filename(root,id,'result'));
    if(result.version===1&&result.id===id&&result.action===request.action&&states.has(result.state))state=result.state;
  }catch{}
  if(state==='queued'&&request.expires_at<=now)state='expired';
  return {request_id:id,action:request.action,state};
}

export async function requestPCPower(owner,input,{env=process.env,root=env.PC_POWER_QUEUE_DIR,now=Date.now()}={}){
  const parsed=powerRequestSchema.parse(input);
  if(!configured(env))throw new HttpError(503,'Windows power connection is not configured.');
  // Check a duplicate before readiness: a lost reply must never create another power command.
  try{
    const previous=await powerRequestStatus(owner,parsed.request_id,{root,now});
    if(previous.action!==parsed.action)throw new HttpError(409,'This request ID belongs to another power action.');
    return {...previous,duplicate:true};
  }catch(error){if(error.status!==404)throw error;}
  if(!(await powerCapabilities({env,root,now})).enabled)throw new HttpError(503,'Windows power connection is not ready.');
  if((await readdir(root)).length>=2000)throw new HttpError(503,'Power request history needs maintenance. Nothing was queued.');
  const request={version:1,id:parsed.request_id,owner_id:String(owner),action:parsed.action,confirmed:true,created_at:now,expires_at:now+45000};
  let handle;
  try{
    handle=await open(filename(root,parsed.request_id,'request'),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
    await handle.writeFile(JSON.stringify(request));
    await handle.sync();
  }catch(error){
    if(error.code!=='EEXIST')throw error;
    let previous;
    for(let attempt=0;attempt<5;attempt++){
      try{previous=await powerRequestStatus(owner,parsed.request_id,{root,now});break;}
      catch(error){if(error.status!==404||attempt===4)throw error;await new Promise(resolve=>setTimeout(resolve,10));}
    }
    if(previous.action!==parsed.action)throw new HttpError(409,'This request ID belongs to another power action.');
    return {...previous,duplicate:true};
  }finally{await handle?.close();}
  return {request_id:parsed.request_id,action:parsed.action,state:'queued',duplicate:false};
}

export async function getPCPowerStatus(owner,id,options={}){
  const env=options.env||process.env;
  if(!id)return powerCapabilities(options);
  if(!configured(env))throw new HttpError(503,'Windows power connection is not configured.');
  return powerRequestStatus(owner,uuid.parse(id),{root:options.root||env.PC_POWER_QUEUE_DIR,now:options.now});
}
