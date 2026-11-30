import {readFile} from 'node:fs/promises';
import {database,query} from '../lib/db.mjs';
try{
  const sql=await readFile(new URL('./010-v7-intake.sql',import.meta.url),'utf8');
  await query(sql);
  console.log('V7 intake table ready. Existing tables and records were not changed.');
}catch(error){console.error('V7 intake migration failed:',error.code||error.name);process.exitCode=1;}
finally{await database().end();}
