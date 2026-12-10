// PG-06A: isolated PostgreSQL adapter. Not wired to the MySQL runtime yet.
import { AsyncLocalStorage } from 'node:async_hooks';
import { observeDatabase } from './backend-telemetry.mjs';

const identifier = value => {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(value) || value.length > 63)
    throw new TypeError('Invalid SQL identifier');
  return '"' + value + '"';
};
function integer(value, fallback, min, max) {
  const n = Number(value ?? fallback);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error('Invalid PostgreSQL numeric configuration');
  return n;
}
export function postgresConfig(env = process.env) {
  for (const key of ['PGHOST','PGDATABASE','PGUSER','PGPASSWORD']) {
    if (!env[key]) throw new Error('PostgreSQL configuration missing: ' + key);
  }
  const schema = env.PGAPP_SCHEMA || 'sasta';
  identifier(schema);
  const sslMode = env.PGSSLMODE || 'verify-full';
  if (!['disable','verify-full'].includes(sslMode)) throw new Error('Unsupported PostgreSQL SSL mode');
  return {
    host: env.PGHOST, port: integer(env.PGPORT,5432,1,65535),
    database: env.PGDATABASE, user: env.PGUSER, password: env.PGPASSWORD,
    ssl: sslMode === 'disable' ? false : {
      rejectUnauthorized: true,
      ...(env.PGSSLROOTCERT_PEM ? {ca:env.PGSSLROOTCERT_PEM.replaceAll('\\n','\n')} : {})
    },
    max: integer(env.PGPOOL_MAX,6,1,30),
    connectionTimeoutMillis: integer(env.PGCONNECT_TIMEOUT_MS,10000,100,60000),
    idleTimeoutMillis: 30000,
    statement_timeout: integer(env.PGSTATEMENT_TIMEOUT_MS,15000,100,120000),
    idle_in_transaction_session_timeout: 20000,
    options: '-c search_path=pg_catalog,' + schema + ' -c timezone=UTC',
    application_name: 'sasta-tengo'
  };
}
export function postgresErrorCode(error) {
  return error?.code || 'PG_REQUEST_FAILED';
}

// Injectable pool factory keeps unit tests independent of the installed driver.
export function createPostgresAdapter({pool, schema='sasta', observe=observeDatabase, maxPending=30, onPoolError=()=>{}}) {
  const context = new AsyncLocalStorage();
  const qualifiedSchema=identifier(schema);
  if (!Number.isSafeInteger(maxPending) || maxPending < 0) throw new TypeError('Invalid queue limit');
  let acquiring=0;
  pool.on?.('error', onPoolError);
  async function acquire() {
    // Bound both in-flight acquisition attempts and waiting work.
    if (acquiring >= (pool.options?.max ?? 6) + maxPending) {
      throw Object.assign(new Error('PostgreSQL pool queue full'),{code:'DB_QUEUE_FULL'});
    }
    acquiring++;
    try {return await pool.connect();}
    finally {acquiring--;}
  }
  async function execute(sql, values=[], connection) {
    const start=performance.now();
    let owned;
    try {
      const client=connection ?? context.getStore() ?? (owned=await acquire());
      const result=await client.query({text:sql,values});
      observe(performance.now()-start,false);
      return result;
    } catch(error) {
      observe(performance.now()-start,true);
      throw error;
    } finally {owned?.release();}
  }
  async function query(sql,values=[],connection) {
    return (await execute(sql,values,connection)).rows;
  }
  async function transaction(work) {
    if (context.getStore()) throw new Error('Nested transactions are not supported; reuse the active transaction');
    const client=await acquire();
    let discard=false;
    try {
      await client.query('BEGIN');
      const result=await context.run(client,()=>work(client));
      await client.query('COMMIT');
      return result;
    } catch(error) {
      try {await client.query('ROLLBACK');}
      catch {discard=true;}
      throw error;
    } finally {client.release(discard);}
  }
  async function insert(table,data,connection) {
    const fields=Object.keys(data);
    if (!fields.length || fields.includes('created_at') || fields.includes('updated_at'))
      throw new TypeError('Invalid insert fields');
    const cols=fields.map(identifier).join(',');
    const params=fields.map((_,i)=>'$'+(i+1)).join(',');
    const result=await query('INSERT INTO '+qualifiedSchema+'.'+identifier(table)+' ('+cols+',created_at,updated_at) VALUES ('+params+',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id',Object.values(data),connection);
    if (result.length!==1 || result[0].id==null) throw new Error('Insert did not return an id');
    return String(result[0].id);
  }
  return Object.freeze({execute,query,transaction,insert,withDatabase:(connection,work)=>context.run(connection,work),close:()=>pool.end()});
}
export async function openPostgresAdapter(env=process.env) {
  const config=postgresConfig(env);
  const {Pool,types}=await import('pg');
  // Preserve exact integer/numeric values and timestamp text until PG-06B
  // explicitly reconciles each API serialization contract.
  const parsers={getTypeParser(oid,format='text'){
    if(format==='text' && [20,1700,1082,1114,1184].includes(oid)) return value=>value;
    return types.getTypeParser(oid,format);
  }};
  const pool=new Pool({...config,types:parsers});
  return createPostgresAdapter({pool,schema:env.PGAPP_SCHEMA||'sasta',onPoolError:error=>{
    console.error(JSON.stringify({event:'postgres_pool_error',code:postgresErrorCode(error)}));
  }});
}
