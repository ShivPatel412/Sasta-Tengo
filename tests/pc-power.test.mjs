import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {powerCapabilities,requestPCPower,powerRequestStatus,powerRequestSchema} from '../lib/pc-power.mjs';

const env={PC_POWER_ENABLED:'1',PC_POWER_QUEUE_DIR:'/run/shiv-pc-power'};
const input={request_id:'15308ac8-5ec5-45d6-9951-0b63260b8102',action:'restart',confirmed:true};
async function fixture(fn){
  const root=await mkdtemp(join(tmpdir(),'shiv-power-'));
  const now=Date.now();
  try{
    await writeFile(join(root,'heartbeat.json'),JSON.stringify({version:1,mode:'live',ready:true,checked_at:new Date(now).toISOString()}));
    await fn({root,env,now});
  }finally{await rm(root,{recursive:true,force:true});}
}
test('power API requires explicit activation, a fresh live worker and a fixed mount',async()=>{
  assert.equal((await powerCapabilities({env:{}})).enabled,false);
  await fixture(async options=>{
    assert.equal((await powerCapabilities(options)).enabled,true);
    assert.equal((await powerCapabilities({...options,now:options.now+15000})).enabled,false);
    assert.equal((await powerCapabilities({...options,now:options.now-5001})).enabled,false);
    assert.equal((await powerCapabilities({...options,env:{...env,PC_POWER_QUEUE_DIR:'/etc'}})).enabled,false);
    for(const patch of [{mode:'dry-run'},{ready:false},{checked_at:'invalid'}]){
      await writeFile(join(options.root,'heartbeat.json'),JSON.stringify({version:1,mode:'live',ready:true,checked_at:new Date(options.now).toISOString(),...patch}));
      await assert.rejects(()=>requestPCPower(7,input,options),error=>error.status===503);
    }
  });
});
test('power submissions accept only confirmed, fixed operations and UUIDs',()=>{
  for(const invalid of [{...input,action:'cmd.exe'},{...input,confirmed:false},{...input,command:'anything'},{...input,request_id:'../../etc/file'}])
    assert.equal(powerRequestSchema.safeParse(invalid).success,false);
});
test('power requests expire, preserve ownership and never resubmit an existing UUID',async()=>fixture(async options=>{
  const results=await Promise.all([requestPCPower(7,input,options),requestPCPower(7,input,options)]);
  assert.equal(results.filter(row=>!row.duplicate).length,1);
  const file=join(options.root,input.request_id+'.request.json');
  const record=JSON.parse(await readFile(file));
  assert.deepEqual(Object.keys(record).sort(),['version','id','owner_id','action','confirmed','created_at','expires_at'].sort());
  assert.equal(record.owner_id,'7');
  assert.equal(record.expires_at-record.created_at,45000);
  assert.equal((await powerRequestStatus(7,input.request_id,{...options,now:options.now+45000})).state,'expired');
  await assert.rejects(()=>powerRequestStatus(8,input.request_id,options),error=>error.status===404);
  await assert.rejects(()=>requestPCPower(7,{...input,action:'shutdown'},options),error=>error.status===409);
  await writeFile(join(options.root,input.request_id+'.result.json'),JSON.stringify({version:1,id:input.request_id,action:'restart',state:'accepted'}));
  await writeFile(join(options.root,'heartbeat.json'),'{}');
  const retry=await requestPCPower(7,input,options);
  assert.equal(retry.duplicate,true);assert.equal(retry.state,'accepted');
  assert.equal((await readFile(file,'utf8')),JSON.stringify(record));
  assert.equal((await requestPCPower(7,{...input,request_id:input.request_id.toUpperCase()},options)).duplicate,true);
}));
test('symlinked worker status and result files cannot be followed',async()=>fixture(async options=>{
  await requestPCPower(7,input,options);
  const elsewhere=join(options.root,'elsewhere.json');
  await writeFile(elsewhere,JSON.stringify({version:1,id:input.request_id,action:input.action,state:'accepted'}));
  await symlink(elsewhere,join(options.root,input.request_id+'.result.json'));
  assert.equal((await powerRequestStatus(7,input.request_id,options)).state,'queued');
  await writeFile(elsewhere,JSON.stringify({version:1,mode:'live',ready:true,checked_at:new Date(options.now).toISOString()}));
  await rm(join(options.root,'heartbeat.json'));
  await symlink(elsewhere,join(options.root,'heartbeat.json'));
  assert.equal((await powerCapabilities(options)).enabled,false);
}));
test('power routes retain authentication, origin, write freeze and rate limits',async()=>{
  const source=await readFile(new URL('../app/api/admin/pc-power/route.js',import.meta.url),'utf8');
  for(const gate of ['await admin()','sameOrigin(request)','assertWritable()','await rateLimit(request'])assert(source.includes(gate));
});
