import mysql from 'mysql2/promise';
import {hyperdriveDatabase} from './hyperdrive-database.mjs';
import {withDatabase} from '../lib/db.mjs';
import {deliver} from '../lib/mail.mjs';
import {GET,POST} from '../lib/public-api.mjs';
import {signProxyRequest} from '../lib/trusted-proxy.mjs';


const readPaths=/^\/api\/v1\/(?:(?:services|projects|experience|education)(?:\/[1-9][0-9]*)?|projects\/featured|projects\/category\/[^/]{1,765})$/;
const mediaPaths=/^\/api\/media\/projects\/[a-f0-9]{64}\.(jpg|png|gif|webp)$/;
const writePaths=new Set(['/api/v1/contacts','/api/v1/appointments','/api/v1/project-requests']);

export function route(request){
  const path=new URL(request.url).pathname;
  if(path==='/dashboard'||path.startsWith('/dashboard/'))return 'dashboard';
  if(path.startsWith('/api/')){
    if(request.method==='GET'&&mediaPaths.test(path))return 'media';
    if(request.method==='GET'&&readPaths.test(path))return 'read';
    if(request.method==='POST'&&writePaths.has(path))return 'write';
    return 'blocked';
  }
  return 'asset';
}

// Fixed origin; never forward browser credentials or follow origin redirects.
export async function forwardPublicApi(
 request,
 fetchOrigin=fetch,
 env={}
){
 const type=route(request);
 if(type!=='read'&&type!=='write')return new Response('Not found',{status:404});
 const incoming=new URL(request.url);
 if(type==='write'){
  const origin=request.headers.get('origin');
  if((origin&&origin!==incoming.origin)||request.headers.get('sec-fetch-site')==='cross-site')
   return Response.json({message:'Request origin is not allowed.'},{status:403,headers:{'Cache-Control':'no-store'}});
 }
 const target=new URL('https://studio.shivpatel.in');
 target.pathname=incoming.pathname;
 target.search=incoming.search;
 const headers=new Headers();
 for(const key of ['accept','content-type','origin']){
  const value=request.headers.get(key);
  if(value)headers.set(key,value);
 }
 try{
  let forwardBody=type==='write'?request.body:undefined;

  if(type==='write'&&env.TRUSTED_PROXY_REQUIRED==='1'){
   if(!env.TRUSTED_PROXY_SECRET)
    throw new Error('Proxy configuration unavailable');

   const ip=request.headers.get('cf-connecting-ip');

   if(!ip)
    throw new Error('Client identity unavailable');

   const reader=request.body?.getReader();

   if(!reader)
    return Response.json(
     {message:'Request body required.'},
     {status:400}
    );

   const chunks=[];
   let total=0;

   while(true){
    const {value,done}=await reader.read();
    if(done)break;

    total+=value.byteLength;

    if(total>64000){
     await reader.cancel();

     return Response.json(
      {message:'Request too large.'},
      {status:413}
     );
    }

    chunks.push(value);
   }

   const bytes=new Uint8Array(total);
   let offset=0;

   for(const chunk of chunks){
    bytes.set(chunk,offset);
    offset+=chunk.byteLength;
   }

   const signed=await signProxyRequest(
    request,
    bytes,
    ip,
    env.TRUSTED_PROXY_SECRET
   );

   for(const [name,value] of Object.entries(signed))
    headers.set(name,value);

   forwardBody=bytes;
  }

  const response=await fetchOrigin(target.toString(),{
   method:request.method,headers,body:forwardBody,
   redirect:'manual',signal:AbortSignal.timeout(15000),
   ...(type==='write'?{duplex:'half'}:{})
  });
  if(response.status>=300&&response.status<400)throw new Error('Unexpected origin redirect');
  const resultHeaders=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  const contentType=response.headers.get('content-type');
  if(contentType)resultHeaders.set('Content-Type',contentType);
  return new Response(response.body,{status:response.status,headers:resultHeaders});
 }catch{
  return Response.json({message:'The service is temporarily unavailable. Please try again.'},{status:503,headers:{'Cache-Control':'no-store'}});
 }
}

// Only content-addressed project images are public; no private media or arbitrary proxying.
export async function forwardPublicMedia(request,fetchOrigin=fetch){
 if(route(request)!=='media')return new Response('Not found',{status:404});
 const path=new URL(request.url).pathname;
 const extension=path.split('.').at(-1);
 const expected='image/'+(extension==='jpg'?'jpeg':extension);
 const target=new URL('https://studio.shivpatel.in');
 target.pathname=path;
 try{
  const response=await fetchOrigin(target.toString(),{
   method:'GET',headers:{accept:expected},redirect:'manual',signal:AbortSignal.timeout(15000)
  });
  if(response.status===404)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
  if(response.status!==200||response.headers.get('content-type')?.split(';')[0].trim()!==expected)throw Error('Invalid media response');
  const length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)<1||Number(length)>4000000))throw Error('Invalid media length');
  const reader=response.body?.getReader();
  if(!reader)throw Error('Missing media body');
  const chunks=[];let total=0;
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>4000000){void reader.cancel().catch(()=>{});throw Error('Invalid media length');}
   chunks.push(value);
  }
  if(total<1||(length!==null&&total!==Number(length)))throw Error('Invalid media length');
  const bytes=new Uint8Array(total);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==path.split('/').at(-1).split('.')[0])throw Error('Media integrity mismatch');
  return new Response(bytes,{status:200,headers:{
   'Content-Type':expected,'Content-Length':String(bytes.byteLength),'Cache-Control':'public, max-age=31536000, immutable',
   'X-Content-Type-Options':'nosniff','Content-Disposition':'inline'
  }});
 }catch{
  return new Response('Media temporarily unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
 }
}

export default {
 async scheduled(event,env,context){
  if(env.PUBLIC_API_MODE==='local')return;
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
    url.protocol='https:';url.hostname='studio.shivpatel.in';url.port='';
    return Response.redirect(url.toString(),302);
  }
  if(type==='asset')return env.ASSETS.fetch(request);
  if(type==='blocked')return new Response('Not found',{status:404});
  if(type==='media')return env.PUBLIC_API_MODE==='local'?forwardPublicMedia(request):new Response('Not found',{status:404});
  if(env.PUBLIC_API_MODE==='local')return forwardPublicApi(request,fetch,env);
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
