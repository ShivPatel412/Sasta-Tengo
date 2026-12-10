import {discoverRepositories} from './github-discovery.mjs';
import {dispatchReviewedRetries} from './automation-retry-dispatcher.mjs';
// Registry is code-owned. No dynamic URLs or arbitrary workflow dispatch.
export function publicDiscoveryHandler({env=process.env,send=fetch}={}){
 return async context=>{
  if(!context?.id||!context?.idempotency_key)return {verified:false};
  const result=await discoverRepositories(new URLSearchParams('page=1'),{env,send});
  return {verified:true,status:'succeeded',count:result.data.length};
 };
}
export function reviewedRetryHandlers({discover}={}){
 const handlers=new Map();
 if(typeof discover==='function')handlers.set('github-public-discovery:github:discover',async context=>{
  const result=await discover(context);
  return result?.verified===true&&result.status==='succeeded'?{verified:true,status:'succeeded'}:{verified:false};
 });
 return handlers;
}
export function createRetryRunner({env=process.env,handlers=new Map(),dispatch=dispatchReviewedRetries,intervalMs=60000,onError=()=>{}}={}){
 let timer=null,busy=false,stopped=false;
 const tick=async()=>{
  if(stopped||busy||env.AUTOMATION_RETRY_DISPATCH_ENABLED!=='1'||env.MIGRATION_READ_ONLY!=='0')return {skipped:true};
  busy=true;
  try{return await dispatch({env,handlers});}finally{busy=false;}
 };
 return {tick,start(){
  if(stopped||timer||env.AUTOMATION_RETRY_DISPATCH_ENABLED!=='1'||env.MIGRATION_READ_ONLY!=='0'||handlers.size===0)return false;
  timer=setInterval(()=>{tick().catch(()=>onError('RETRY_DISPATCH_FAILED'));},Math.max(60000,Math.min(300000,Number(intervalMs)||60000)));timer.unref?.();return true;
 },stop(){stopped=true;if(timer)clearInterval(timer);timer=null;}};
}
