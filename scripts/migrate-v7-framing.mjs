import {readFile} from 'node:fs/promises';
import {database,query} from '../lib/db.mjs';
try{
 const sql=await readFile(new URL('./011-v7-framing.sql',import.meta.url),'utf8');
 for(const statement of sql.split(';').map(x=>x.trim()).filter(Boolean))await query(statement);
 console.log('V7 framing review tables ready; existing tables and records unchanged.');
}catch(error){console.error('V7 framing migration failed:',error.code||error.name);process.exitCode=1;}
finally{await database().end();}

