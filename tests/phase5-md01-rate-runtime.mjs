import assert from 'node:assert/strict';
import {query,database} from './lib/db.mjs';
try{
 assert.equal(process.env.DB_NAME,'md01_isolated');
 await query('DELETE FROM next_rate_limits');
 const statuses=[];
 for(let batch=0;batch<20;batch++)await Promise.all(Array.from({length:6},async()=>{
  const response=await fetch('http://md01-app:3000/api/admin/master-kpis',{headers:{cookie:'shiv_admin='+'a'.repeat(64)},signal:AbortSignal.timeout(15000)});
  await response.arrayBuffer();statuses.push(response.status);
 }));
 assert.equal(statuses.filter(s=>s===200).length,120);
 const limited=await fetch('http://md01-app:3000/api/admin/master-kpis',{headers:{cookie:'shiv_admin='+'a'.repeat(64)}});
 assert.equal(limited.status,429);
 console.log('PASS 120 authenticated Overview reads allowed; request 121 rejected with HTTP 429');
 await query('DELETE FROM next_rate_limits');
}finally{await database().end();}
