import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,query} from '../lib/db.mjs';
import {saveV7Intake,v7Requests} from '../lib/v7-intake.mjs';
const connection=await database().getConnection();
try{
  await connection.beginTransaction();
  const run=(sql,values)=>query(sql,values,connection);
  const owner='0',input={request_id:randomUUID(),youtube_url:'https://youtu.be/V7fixture01',rights_confirmed:true};
  const first=await saveV7Intake(owner,input,{run});
  assert.equal(first.state,'WAITING_ANALYSIS_AUTHORIZATION');
  const second=await saveV7Intake(owner,input,{run});
  assert.equal(second.duplicate,true);
  const rows=await v7Requests(owner,{run});
  assert.ok(rows.some(row=>row.request_id===input.request_id));
  assert.equal(first.automatic_processing,false);
  assert.equal(first.public_release_enabled,false);
  await connection.rollback();
  const persisted=await run('SELECT request_id FROM next_v7_source_requests WHERE request_id=?',[input.request_id]);
  assert.equal(persisted.length,0);
  console.log('PASS: isolated V7 insert/read/duplicate contracts; transaction rolled back; zero persisted fixture requests.');
}catch(error){
  await connection.rollback();
  console.error('V7 intake database acceptance failed:',error.code||error.name);
  process.exitCode=1;
}finally{connection.release();await database().end();}
