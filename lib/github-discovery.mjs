import {z} from 'zod';
import {HttpError} from './db.mjs';
import {limitedText} from './github-import.mjs';
const ownerPattern=/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
export async function discoverRepositories(search,{env=process.env,send=fetch,inventory=false,signal}={}){
 const owner=env.PROJECT_GITHUB_OWNER;
 if(!ownerPattern.test(owner||''))throw new HttpError(503,'GitHub owner is not configured.');
 const page=z.coerce.number().int().min(1).max(100).parse(search.get('page')||1);
 const url=new URL('https://api.github.com/users/'+encodeURIComponent(owner)+'/repos');
 url.search=new URLSearchParams({type:'owner',sort:'updated',per_page:'50',page:String(page)});
 const response=await send(url,{headers:{Accept:'application/vnd.github+json','User-Agent':'Shiv-Project-Discovery',...(env.GITHUB_TOKEN?{Authorization:'Bearer '+env.GITHUB_TOKEN}:{})},redirect:'error',signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),cache:'no-store'});
 if(!response.ok)throw new HttpError(503,response.status===403||response.status===429?'GitHub discovery is rate limited. Review the provider retry window.':'GitHub discovery is unavailable.');
 let rows;try{rows=JSON.parse(await limitedText(response,1000000));}catch{throw new HttpError(503,'GitHub discovery returned an invalid response.');}
 if(!Array.isArray(rows))throw new HttpError(503,'GitHub discovery returned an invalid response.');
 const repositories=rows.filter(r=>r.owner?.login?.toLowerCase()===owner.toLowerCase()&&!r.private&&/^[\w.-]{1,100}$/.test(r.name||''));
 return {data:repositories.filter(r=>!r.fork&&!r.archived&&!r.disabled).map(r=>({
 repository:owner+'/'+r.name,github_url:'https://github.com/'+owner+'/'+r.name,
 description:typeof r.description==='string'?r.description.slice(0,1000):'',
 default_branch:r.default_branch,pushed_at:r.pushed_at,updated_at:r.updated_at,
 homepage:typeof r.homepage==='string'&&/^https:\/\//.test(r.homepage)?r.homepage:null
 })),page,has_more:rows.length===50,manual_approval_required:true,
   ...(inventory?{public_repositories:repositories.map(r=>owner+'/'+r.name)}:{})};
}
