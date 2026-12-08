// Local workerd harness. Never requests the fixed production origin.
import worker,{route,forwardPublicApi,forwardPublicMedia} from '../../../../hosting/public-worker.mjs';
const localFetch=(url,options)=>{const original=new URL(url);original.protocol='http:';original.host='127.0.0.1:18992';return fetch(original,options)};
export default {fetch(request,env,ctx){
 const type=route(request);
 if(type==='read'||type==='write')return forwardPublicApi(request,localFetch,env);
 if(type==='media')return forwardPublicMedia(request,localFetch);
 return worker.fetch(request,env,ctx);
}};
