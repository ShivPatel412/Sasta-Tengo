import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
const db=database();
try{
 assert.equal(process.env.DB_NAME,'phase04');
 const [rows]=await db.query("SELECT status,version,execution_id FROM next_automation_executions WHERE workflow_id='qa05-n8n-runtime'");
 assert.equal(rows.length,1);
 assert.equal(rows[0].status,'succeeded');
 assert.equal(Number(rows[0].version),3);
 assert.match(rows[0].execution_id,/^[A-Za-z0-9_.:-]{1,128}$/);
 console.log('PASS actual isolated n8n execution completed backend callback and persisted execution identity');
}finally{await db.end();}
