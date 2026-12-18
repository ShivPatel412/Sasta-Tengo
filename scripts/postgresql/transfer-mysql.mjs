import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import mysql from 'mysql2/promise';
import pg from 'pg';

export function identifier(s){if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s))throw Error('Invalid SQL identifier');return '"'+s+'"';}
const myid=s=>{identifier(s);return '`'+s+'`';};
const hash=s=>createHash('sha256').update(s).digest('hex');
export function normalize(v,t){
 if(v===null)return null;
 if(v===undefined)throw Error('Missing column value');
 if(t==='boolean'){if([true,1,'1','true','t'].includes(v))return true;if([false,0,'0','false','f'].includes(v))return false;throw Error('Invalid boolean');}
 if(['smallint','integer','bigint'].includes(t)){if(!/^-?\d+$/.test(String(v)))throw Error('Invalid integer');const n=BigInt(v),bits={smallint:16,integer:32,bigint:64}[t];if(n<-(1n<<BigInt(bits-1))||n>=(1n<<BigInt(bits-1)))throw Error('Integer overflow');return n.toString();}
 if(t==='numeric'||t==='decimal'){const s=String(v);if(!/^-?\d+(\.\d+)?$/.test(s))throw Error('Invalid decimal');const [a,b='']=s.split('.');const f=b.replace(/0+$/,'');return (a.startsWith('-')&&BigInt(a)===0n&&f?'-0':BigInt(a).toString())+(f?'.'+f:'');}
 if(t==='jsonb'||t==='json'){if(typeof v!=='string')throw Error('JSON must remain lossless text');return v;}
 if(t==='bytea'){if(!Buffer.isBuffer(v))throw Error('Expected binary');return v.toString('hex');}
 if(t==='timestamp with time zone'||t==='timestamp without time zone'){let s=v instanceof Date?v.toISOString():String(v).replace(' ','T');if(!/(Z|[+-]\d\d(?::?\d\d)?)$/i.test(s))s+='Z';s=s.replace(/([+-]\d\d)$/,'$1:00');if(/\.\d{3}\d*[1-9]\d*(?:Z|[+-]\d\d:\d\d)$/i.test(s))throw Error('Unsupported submillisecond precision');const d=new Date(s);if(!Number.isFinite(d.getTime()))throw Error('Invalid timestamp');return d.toISOString();}
 if(t==='date'){const s=String(v);if(!/^\d{4}-\d\d-\d\d$/.test(s)||new Date(s).toISOString().slice(0,10)!==s)throw Error('Invalid date');return s;}
 if(['character','character varying','text','uuid'].includes(t)){if(typeof v!=='string')throw Error('Expected text');return t==='character'?v.trimEnd():v;}
 throw Error('Unsupported target type: '+t);
}
export function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
export const digest=rows=>hash(rows.map(canonical).sort().join('\n'));
export function orderTables(tables,edges){const pending=new Set(tables),out=[];while(pending.size){const ready=[...pending].filter(t=>!edges.some(([child,parent])=>child===t&&parent!==t&&pending.has(parent))).sort();if(!ready.length)throw Error('Foreign key cycle');for(const t of ready){pending.delete(t);out.push(t);}}return out;}
const required=k=>{const v=process.env[k];if(!v)throw Error('Missing environment: '+k);return v;};
const seedTables=new Set(['next_booking_mutex']);
export async function migrate(){
 const mode=process.argv.includes('--apply')?'apply':'dry-run';
 const schema=required('PGAPP_SCHEMA');
 if(!['sasta','sasta_pg07_rehearsal'].includes(schema))throw Error('Unapproved destination schema');
 if(mode==='apply'){
 const rehearsal=schema==='sasta_pg07_rehearsal'&&process.env.PG07_REHEARSAL_APPROVED==='1';
 const production=schema==='sasta'&&process.env.PG07_PRODUCTION_IMPORT_APPROVED==='1'&&process.env.PG07_REHEARSAL_VERIFIED==='1'&&process.env.PG07_ALL_WRITERS_FROZEN==='1'&&process.env.PG07_ROLLBACK_VERIFIED==='1';
 if(!rehearsal&&!production)throw Error('Persistent import requires explicit destination-specific approval');
 }
 if(required('MYSQL_DATABASE')!=='shiv_master_local'||required('PGDATABASE')!=='sasta_tengo')throw Error('Unexpected database');
 if(process.env.PG07_SOURCE_FROZEN!=='1')throw Error('Confirm source write freeze before rehearsal');
 const source=await mysql.createConnection({host:required('MYSQL_HOST'),port:Number(required('MYSQL_PORT')),user:required('MYSQL_USER'),password:required('MYSQL_PASSWORD'),database:'shiv_master_local',timezone:'Z',dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,jsonStrings:true,decimalNumbers:false});
 const target=new pg.Client({host:required('PGHOST'),port:Number(required('PGPORT')),database:'sasta_tengo',user:required('PGUSER'),password:required('PGPASSWORD'),statement_timeout:30000,connectionTimeoutMillis:5000});
 let active=false,stage='connect';const report=[];
 try{
  await target.connect();
  await source.query("SET SESSION time_zone='+00:00'");
  await source.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await source.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  await target.query('BEGIN');active=true;
  await target.query("SET LOCAL TIME ZONE 'UTC'");
  await target.query('SET LOCAL ROLE sasta_pg_migration');
  await target.query('SET LOCAL search_path TO pg_catalog,'+identifier(schema));
  const q=(t)=>identifier(schema)+'.'+identifier(t);
  const lock=await target.query("SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok",['sasta_pg_migration:'+schema]);if(!lock.rows[0].ok)throw Error('Migration lock busy');
  const ledger=await target.query("SELECT count(*)::int n FROM "+q('next_schema_migrations')+" WHERE status='applied'");if(ledger.rows[0].n!==36)throw Error('Incomplete target migrations');
  const [tables]=await source.query("SELECT TABLE_NAME AS name,ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME");
  if(!tables.length||tables.some(t=>t.engine!=='InnoDB'))throw Error('Nontransactional or missing source tables');
  const names=tables.map(t=>t.name);if(names.includes('next_schema_migrations'))throw Error('Unexpected source ledger');
  const [cols]=await source.query('SELECT TABLE_NAME AS t,COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY ORDINAL_POSITION');
  const targetCols=(await target.query("SELECT table_name AS t,column_name AS c,data_type AS ty,is_identity,column_default,is_nullable FROM information_schema.columns WHERE table_schema=$1",[schema])).rows;
  const edges=(await target.query("SELECT a.relname child,b.relname parent FROM pg_constraint c JOIN pg_class a ON a.oid=c.conrelid JOIN pg_class b ON b.oid=c.confrelid JOIN pg_namespace n ON n.oid=a.relnamespace WHERE n.nspname=$1 AND c.contype='f'",[schema])).rows.map(x=>[x.child,x.parent]);
  // Lock all imported tables before checking target emptiness.
  for(const t of [...names].sort())await target.query('LOCK TABLE '+q(t)+' IN ACCESS EXCLUSIVE MODE');
  for(const t of orderTables(names,edges)){
   stage=t;const sourceCols=cols.filter(x=>x.t===t).map(x=>x.c),dest=targetCols.filter(x=>x.t===t),mapping=sourceCols.map(c=>{const d=dest.find(x=>x.c===c);if(!d)throw Error('Missing mapping '+t+'.'+c);return d;});
   if(dest.some(d=>!sourceCols.includes(d.c)&&d.is_nullable==='NO'&&!d.column_default&&d.is_identity!=='YES'))throw Error('Missing required target column '+t);
   const selection=sourceCols.map(myid).join(','),pselect=sourceCols.map(identifier).join(',');
   const readSelect=mapping.map(d=>['json','jsonb','date','timestamp with time zone','timestamp without time zone'].includes(d.ty)?identifier(d.c)+'::text AS '+identifier(d.c):identifier(d.c)).join(',');
   const [raw]=await source.query('SELECT '+selection+' FROM '+myid(t)+' LIMIT 10001');
   if(raw.length>10000)throw Error('Table exceeds bounded rehearsal limit: '+t);
   const canonicalRow=r=>Object.fromEntries(mapping.map(d=>[d.c,normalize(r[d.c],d.ty)]));
   const expected=[];for(const row of raw){const r=canonicalRow(row);for(const d of mapping.filter(d=>['json','jsonb'].includes(d.ty))){if(r[d.c]!==null)r[d.c]=(await target.query('SELECT $1::jsonb::text AS value',[r[d.c]])).rows[0].value;}expected.push(r);}
   const existing=(await target.query('SELECT '+readSelect+' FROM '+q(t)+' LIMIT 10001')).rows.map(canonicalRow);
   if(existing.length){if(!seedTables.has(t)||digest(existing)!==digest(expected))throw Error('Unexpected nonempty target: '+t);}
   else for(const r of expected){
    const values=mapping.map(d=>{const v=r[d.c];return v===null?null:d.ty==='bytea'?Buffer.from(v,'hex'):v;});
    await target.query('INSERT INTO '+q(t)+' ('+pselect+') OVERRIDING SYSTEM VALUE VALUES ('+values.map((_,i)=>'$'+(i+1)).join(',')+')',values);
   }
   const actual=(await target.query('SELECT '+readSelect+' FROM '+q(t))).rows.map(canonicalRow);
   if(actual.length!==expected.length||digest(actual)!==digest(expected))throw Error('Record checksum mismatch: '+t);
   // ALTER SEQUENCE RESTART is transactional, unlike setval().
   for(const d of mapping.filter(d=>d.is_identity==='YES')){
    const seq=(await target.query('SELECT pg_get_serial_sequence($1,$2) AS seq',[q(t),d.c])).rows[0].seq;
    if(!seq)throw Error('Identity sequence missing: '+t);
    const parts=seq.split('.');if(parts.length!==2||parts[0]!==schema)throw Error('Unexpected identity sequence');
    const max=(await target.query('SELECT max('+identifier(d.c)+')::text AS n FROM '+q(t))).rows[0].n;
    const next=max===null?1n:BigInt(max)+1n;if(next<1n||next>9223372036854775807n)throw Error('Identity overflow');
    await target.query('ALTER SEQUENCE '+parts.map(identifier).join('.')+' RESTART WITH '+next);
   }
   report.push({table:t,rows:actual.length,checksumMatch:true});
  }
  await target.query(mode==='apply'?'COMMIT':'ROLLBACK');active=false;
  console.log(JSON.stringify({mode,schema,tables:report.length,rows:report.reduce((a,b)=>a+b.rows,0),verified:report,persisted:mode==='apply'},null,2));
 }catch(e){console.error('Failed stage:',stage);throw e;}finally{if(active)await target.query('ROLLBACK').catch(()=>{});await source.rollback().catch(()=>{});await source.end();await target.end().catch(()=>{});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)migrate().catch(e=>{console.error('Migration stopped:',e.code||'VALIDATION_ERROR');process.exitCode=1;});
