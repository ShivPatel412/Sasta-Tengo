import {HttpError} from './db.mjs';
const SHA=/^[a-f0-9]{64}$/;
const KINDS=['video.mp4','instagram.jpg','youtube.jpg'];
export async function privateMedia({jobId,asset,kind,range,head=false,download=false,submissions,snapshot,send=fetch,now=Date.now()}){
  if(!SHA.test(asset)||!KINDS.includes(kind))throw new HttpError(404,'Private reel not found.');
  const source=submissions.find(row=>row.request_id===jobId);
  if(!source)throw new HttpError(404,'Private reel not found.');
  const job=snapshot?.automations?.gaming_v71?.jobs?.find(row=>row.id===jobId&&row.video_id===source.video_id);
  const row=job?.private_reels?.find(r=>r.asset_sha256===asset&&r.approved===false&&r.published===false);
  if(!row||!(row.url_expires_unix*1000>now))throw new HttpError(503,'Private media connection is refreshing.');
  let url;
  try{url=new URL(row.media_urls?.[kind]||'https://invalid.local');}
  catch{throw new HttpError(503,'Private media connection is unavailable.');}
  if(url.origin!=='https://media.shivpatel.in'||url.pathname!=='/v7-assets/private/'+asset+'/'+kind||
    !/^\d+$/.test(url.searchParams.get('exp')||'')||Number(url.searchParams.get('exp'))*1000<=now)
    throw new HttpError(503,'Private media connection is unavailable.');
  if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))throw new HttpError(416,'Unsupported byte range.');
  const response=await send(url,{method:head?'HEAD':'GET',redirect:'error',cache:'no-store',
    headers:{'User-Agent':'ShivControlRoom/1.0',...(range?{Range:range}:{})},signal:AbortSignal.timeout(120000)});
  if(![200,206,416].includes(response.status))throw new HttpError(503,'Private media is unavailable.');
  const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  for(const name of ['content-type','content-length','content-range','accept-ranges','etag'])
    if(response.headers.has(name))headers.set(name,response.headers.get(name));
  if(download&&kind==='video.mp4')headers.set('Content-Disposition','attachment; filename="'+asset+'.mp4"');
  return new Response(head?null:response.body,{status:response.status,headers});
}

