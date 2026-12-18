import {requestContext,correlationId,observeRequest,observeDatabase,structuredLog} from './backend-telemetry.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import mysql from 'mysql2/promise';
import {openPostgresAdapter} from './db-postgres.mjs';
import {sqlDialect} from './auth-sql.mjs';
import { isLocalPreview } from './preview.mjs';
let pool;
let postgresPool;
// Keep PostgreSQL opt-in and staging-only until every module is converted.
function activeDialect(){
 const dialect=sqlDialect();
 if(dialect==='postgres') {
  const staging=process.env.PG_MIGRATION_STAGING==='1' && process.env.PG_PRODUCTION_APPROVED!=='1' && process.env.PGAPP_SCHEMA==='sasta_pg05_val';
  const production=process.env.PG_PRODUCTION_APPROVED==='1' && process.env.PG_MIGRATION_STAGING!=='1' && process.env.PGAPP_SCHEMA==='sasta' && process.env.PGDATABASE==='sasta_tengo' && process.env.PGUSER==='sasta_pg_runtime';
  if(!staging&&!production) throw new Error('PostgreSQL backend requires explicit schema-scoped opt-in');
 }
 return dialect;
}
async function postgres(){
 return postgresPool ??= openPostgresAdapter().catch(error=>{postgresPool=undefined;throw error;});
}
export async function closePostgresDatabase(){
 const pending=postgresPool;postgresPool=undefined;
 if(pending)await (await pending).close();
}
const requestDatabase=new AsyncLocalStorage();
export function withDatabase(connection,work){return requestDatabase.run(connection,work);}
export function createDatabase() {
  if(activeDialect()!=='mysql') throw new Error('Use the asynchronous PostgreSQL query interface');
  if (!process.env.DB_HOST || !process.env.DB_NAME || !process.env.DB_USER) throw new Error('Database configuration missing');
  return mysql.createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'false' ? undefined : {
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replaceAll('\\n', '\n') } : {})
    },
    connectionLimit: 6, waitForConnections: true, queueLimit: 30,
    connectTimeout: 10000, timezone: 'Z', dateStrings: true,
    supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false
  });
}
export function database(){
  if(activeDialect()!=='mysql') throw new Error('Direct MySQL pool access is unavailable in PostgreSQL mode');
  return requestDatabase.getStore() ?? (pool ??= createDatabase());
}
export function databaseErrorCode(error){
  if(error?.message==='Queue limit reached.')return 'DB_QUEUE_FULL';
  if(error?.message==='No connections available.')return 'DB_POOL_UNAVAILABLE';
  return error?.code;
}
export async function query(sql, values = [], connection) {
  if(activeDialect()==='postgres') return (await postgres()).query(sql,values,connection ?? requestDatabase.getStore());
  connection ??= database();
  const start=performance.now();
  try{const [rows]=await connection.execute(sql,values);observeDatabase(performance.now()-start,false);return rows;}
  catch(error){observeDatabase(performance.now()-start,true);throw error;}
}
export async function transaction(work) {
  if(activeDialect()==='postgres'){
    if(requestDatabase.getStore())throw new Error('Nested transactions are not supported');
    return (await postgres()).transaction(connection=>requestDatabase.run(connection,()=>work(connection)));
  }
  const connection = await database().getConnection();
  let reusable = true;
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); }
    catch {
      // A failed rollback leaves transaction state unknown. Discard this connection.
      reusable = false;
    }
    throw error;
  } finally {
    if (reusable) connection.release();
    else connection.destroy();
  }
}
export async function insert(table, data, connection) {
  if(activeDialect()==='postgres')return (await postgres()).insert(table,data,connection ?? requestDatabase.getStore());
  // Callers supply fixed table names and validated field names, never request keys.
  const fields = Object.keys(data);
  const result = await query(`INSERT INTO \`${table}\` (${fields.map(k => `\`${k}\``).join(',')},created_at,updated_at) VALUES (${fields.map(() => '?').join(',')},UTC_TIMESTAMP(),UTC_TIMESTAMP())`, Object.values(data), connection);
  return String(result.insertId);
}
export function assertWritable() {
  if (isLocalPreview()) throw new HttpError(503, 'Local preview: submissions are disabled until a database is configured.');
  if (process.env.MIGRATION_READ_ONLY !== '0') throw new HttpError(503, 'Migration review mode: changes are disabled.');
}
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function handleResponse(work) {
  try {
    const response=await work();
    if(response instanceof Response && !response.headers.has('Cache-Control')){
      const headers=new Headers(response.headers);
      headers.set('Cache-Control','no-store');
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return response;
  }
  catch (error) {
    if (error.name === 'ZodError') return Response.json({ message: 'Please check your details.', errors: error.flatten().fieldErrors }, { status: 422, headers: { 'Cache-Control': 'no-store' } });
    if (error instanceof HttpError) return Response.json({ message: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
    // Never return SQL, credentials, submitted form contents or driver diagnostics.
    structuredLog('api_failure',{code:databaseErrorCode(error),status:503});
    return Response.json({ message: 'The service is temporarily unavailable. Please try again.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
export async function handle(work){
 return requestContext(async()=>{
  const start=performance.now();
  const response=await handleResponse(work);
  observeRequest(response.status,performance.now()-start);
  const headers=new Headers(response.headers);headers.set('X-Correlation-ID',correlationId());
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 });
}
export async function body(request, maxBytes = 64000) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(415, 'JSON required.');
  const length=request.headers.get('content-length');
  if(length!==null && (!/^\d+$/.test(length)||Number(length)>maxBytes))throw new HttpError(413,'Request too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Request body required.');
  const chunks = []; let total = 0;
  while (true) {
    const { value, done } = await reader.read(); if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { void reader.cancel().catch(()=>{}); throw new HttpError(413, 'Request too large.'); }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'Invalid JSON.'); }
}

export function pageNumber(value){
  const parsed=Number(value);
  return Number.isFinite(parsed)?Math.max(1,Math.min(1000000,Math.floor(parsed))):1;
}
export function validRecordId(value){
  return typeof value==='string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value)<=18446744073709551615n;
}
