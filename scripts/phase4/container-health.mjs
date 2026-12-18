import {createDatabase,query,closePostgresDatabase} from '../../lib/db.mjs';
import {sqlDialect} from '../../lib/auth-sql.mjs';

let db;
try {
 const postgres=sqlDialect()==='postgres';
 if(!postgres)db=createDatabase();
 const [response]=await Promise.all([
  fetch('http://127.0.0.1:3000/',{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(5000)}),
  postgres?query('SELECT 1 AS ready'):db.query({sql:'SELECT 1 AS ready',timeout:5000})
 ]);
 if(response.status!==200)throw Error('HTTP readiness unavailable');
}catch{
 console.error('Container readiness unavailable');
 process.exitCode=1;
}finally{
 if(db)await db.end();
 else await closePostgresDatabase();
}
