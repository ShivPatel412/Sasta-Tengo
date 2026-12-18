// Explicit SQL pairs; no automatic rewriting of arbitrary SQL.
import {sqlDialect} from './auth-sql.mjs';
export function queueStatement(mysql,postgres){return sqlDialect()==='postgres'?postgres:mysql;}
export function changedRows(result){return Number(result?.rowCount??result?.affectedRows??0);}
export function assertSafeDispatch(env,provider,defaultProvider){
 if(sqlDialect()==='postgres' && (process.env.PG_MIGRATION_STAGING!=='1'||process.env.PGAPP_SCHEMA!=='sasta_pg05_val'||env.PG_QUEUE_TEST_ONLY!=='1'||provider===defaultProvider))throw new Error('PostgreSQL dispatch requires isolated staging and a mock provider');
}
