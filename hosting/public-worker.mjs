import mysql from 'mysql2/promise';
import {hyperdriveDatabase} from './hyperdrive-database.mjs';
import {withDatabase} from '../lib/db.mjs';
import {deliver} from '../lib/mail.mjs';
import {GET,POST} from '../lib/public-api.mjs';

const readPaths=/^\/api\/v1\/(?:(?:services|projects|experience|education)(?:\/[1-9][0-9]*)?|projects\/featured|projects\/category\/[^/]{1,765})$/;
const writePaths=new Set(['/api/v1/contacts','/api/v1/appointments','/api/v1/project-requests']);

export function route(request){
  const path=new URL(request.url).pathname;
  if(path==='/dashboard'||path.startsWith('/dashboard/'))return 'dashboard';
  if(path.startsWith('/api/')){
    if(request.method==='GET'&&readPaths.test(path))return 'read';
    if(request.method==='POST'&&writePaths.has(path))return 'write';
    return 'blocked';
  }
  return 'asset';
}

export default {
 async scheduled(event,env,context){
  context.waitUntil((async()=>{
   let pool;
   try{
    if(!env.HYPERDRIVE)throw new Error('Database binding missing');
    pool=mysql.createPool({host:env.HYPERDRIVE.host,port:env.HYPERDRIVE.port,user:env.HYPERDRIVE.user,password:env.HYPERDRIVE.password,database:env.HYPERDRIVE.database,connectionLimit:1,connectTimeout:10000,timezone:'Z',dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false,disableEval:true});
    pool=await hyperdriveDatabase(pool);
    await withDatabase(pool,()=>deliver());
   }catch(error){console.error('Mail retry failed',{category:error.code||error.name});}
   finally{if(pool)await pool.end().catch(()=>{});}
  })());
 },
 async fetch(request,env,context){
  const type=route(request);
  if(type==='dashboard'){
    const url=new URL(request.url);
    url.protocol='https:';url.host='studio.shivpatel.in';
    return Response.redirect(url.toString(),302);
  }
  if(type==='asset')return env.ASSETS.fetch(request);
  if(type==='blocked')return new Response('Not found',{status:404});
  let path;
  try{path=new URL(request.url).pathname.split('/').slice(3).map(decodeURIComponent);}
  catch{return Response.json({message:'Invalid URL encoding'},{status:400});}
  let pool;
  try{
    if(!env.HYPERDRIVE)throw new Error('Database binding is not configured');
    pool=mysql.createPool({
      host:env.HYPERDRIVE.host,port:env.HYPERDRIVE.port,
      user:env.HYPERDRIVE.user,password:env.HYPERDRIVE.password,database:env.HYPERDRIVE.database,
      connectionLimit:1,connectTimeout:10000,timezone:'Z',dateStrings:true,
      supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false,disableEval:true
    });
    pool=await hyperdriveDatabase(pool);
    return await withDatabase(pool,async()=>{
      const tasks=[];
      const params={params:Promise.resolve({path})};
      const response=type==='read'?await GET(request,params):
        await POST(request,params,work=>tasks.push(work()));
      context.waitUntil(Promise.allSettled(tasks).finally(()=>pool.end()));
      return response;
    });
  }catch(error){
    console.error('Public edge database failure',{category:error.code||error.name,number:error.errno,state:error.sqlState,reason:/certificate|tls|ssl/i.test(error.message)?'TLS':/unsupported|not supported/i.test(error.message)?'UNSUPPORTED':/internal error/i.test(error.message)?'INTERNAL':/escaping mode/i.test(error.message)?'SQL_MODE':'OTHER'});
    if(pool)await pool.end().catch(()=>{});
    return Response.json({message:'The service is temporarily unavailable. Please try again.'},{status:503});
  }
 }
};
