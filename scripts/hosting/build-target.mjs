import {cp,mkdir,writeFile,symlink,rename,lstat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=resolve(fileURLToPath(new URL('../..',import.meta.url)));
const target=process.argv[2];
if(!['public','dashboard'].includes(target))throw Error('Use public or dashboard');
const buildId=process.env.HOSTING_BUILD_ID;
if(buildId&&!/^[a-z0-9-]{1,64}$/.test(buildId))throw Error('Invalid build ID');
if(target==='dashboard'&&!buildId)throw Error('Set HOSTING_BUILD_ID to a unique release before building a live dashboard');
const destination=resolve(root,'../shivpatel-hosting-builds',target+(buildId?'-'+buildId:''));
if(existsSync(destination)){
  if((await lstat(destination)).isSymbolicLink())throw Error('Build destination must be a directory');
  await rename(destination,destination+'-previous-'+Date.now());
}
await mkdir(destination,{recursive:true,mode:0o700});
const excluded=new Set(['node_modules','.git','.next','.hosting','out','.wrangler','private','backups','.local','.vercel']);
const publicExcluded=new Set(['api','dashboard','master-assets','invitation']);
const dashboardExcluded=new Set(['(portfolio)','hire','invitation','sitemap.xml']);
await cp(root,destination,{
 recursive:true,
 filter(path){
  if(path===root)return true;
  const name=basename(path);
  if(excluded.has(name)||(name.startsWith('.env')||name.startsWith('.dev.vars')))return false;
  const relative=path.slice(root.length+1).split('/');
  if(relative[0]==='app'&&relative.length===2){
   if(target==='public'&&publicExcluded.has(relative[1]))return false;
   if(target==='dashboard'&&dashboardExcluded.has(relative[1]))return false;
  }
  if(target==='dashboard'&&relative[0]==='app'&&relative[1]==='api'&&relative[2]==='v1')return false;
  return true;
 }
});
await symlink(join(root,'node_modules'),join(destination,'node_modules'),'dir');
const original=(await import(join(root,'next.config.mjs'))).default;
const headers=(await original.headers())[0].headers;
if(target==='public'){
 await writeFile(join(destination,'next.config.mjs'),"export default {output:'export',images:{unoptimized:true},poweredByHeader:false};\n");
 await writeFile(join(destination,'public','_headers'),'/*\n'+headers.map(h=>'  '+h.key+': '+h.value).join('\n')+'\n');
 await writeFile(join(destination,'public','_redirects'),[
  '/dashboard https://studio.shivpatel.in/dashboard 302',
  '/dashboard/* https://studio.shivpatel.in/dashboard/:splat 302',
  '/invitation /invitation.html 302'
 ].join('\n')+'\n');
}else{
 await writeFile(join(destination,'app','page.jsx'),"import {redirect} from 'next/navigation';\nexport default function Page(){redirect('/dashboard');}\n");
}
const result=spawnSync(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'build','--webpack'],{
 cwd:destination,stdio:'inherit',
 env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',WORKSPACE_ALLOW_MIGRATION:'0',PROJECT_ALLOW_MIGRATION:'0'}
});
if(result.status!==0)process.exit(result.status||1);
const manifest={
 target,publicOrigin:'https://www.shivpatel.in',dashboardOrigin:'https://studio.shivpatel.in',
 status:target==='public'?'STATIC_FRONTEND_BUILT_BACKEND_REQUIRED':'DASHBOARD_BUILT_RUNTIME_CONFIGURATION_REQUIRED',
 publicApi:target==='public'?'Existing projects, booking and contact APIs require an always-on backend before cutover':null,
 gpuProcessing:'Local PC',publishingEnabled:false,liveDnsChanged:false
};
await writeFile(join(destination,'hosting-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(manifest));
