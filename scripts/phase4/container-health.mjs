import {createDatabase} from '../../lib/db.mjs';
const db=createDatabase();
try{
 const [response]=await Promise.all([
  fetch('http://127.0.0.1:3000/',{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(5000)}),
  db.query({sql:'SELECT 1 AS ready',timeout:5000})
 ]);
 if(response.status!==200)throw Error();
}catch{console.error('Container readiness unavailable');process.exitCode=1;}
finally{await db.end();}
