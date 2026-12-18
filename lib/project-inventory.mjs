import {HttpError,query} from './db.mjs';
import {discoverRepositories} from './github-discovery.mjs';
import {githubRepository} from './github-import.mjs';

const inventoryTtl=90000;
let cache;

async function fetchRepositories(){
  const signal=AbortSignal.timeout(12000);
  const repositories=new Map(),publicRepos=new Set();
  for(let page=1;page<=100;page++){
    const batch=await discoverRepositories(new URLSearchParams({page:String(page)}),{inventory:true,signal});
    for(const repo of batch.data)repositories.set(repo.repository.toLowerCase(),repo);
    for(const name of batch.public_repositories)publicRepos.add(name.toLowerCase());
    if(!batch.has_more)return {repositories:[...repositories.values()],publicRepos};
  }
  throw new HttpError(503,'GitHub repository inventory exceeded the page limit.');
}

function loadRepositories(){
  const owner=process.env.PROJECT_GITHUB_OWNER;
  if(cache?.owner===owner&&cache?.expiresAt>Date.now())return cache.promise;
  const entry={owner,expiresAt:Date.now()+inventoryTtl};
  entry.promise=fetchRepositories().catch(error=>{
    if(cache===entry)cache=null;
    throw error;
  });
  cache=entry;
  return entry.promise;
}

function repoKey(url){
  try{
    const {owner,repository}=githubRepository(url);
    return `${owner}/${repository}`.toLowerCase();
  }catch{return null;}
}

export async function getProjectInventory({run=query,repositories=loadRepositories}={}){
  const [projects,drafts,remote]=await Promise.all([
    run('SELECT id,github_url FROM projects'),
    run('SELECT repository,status FROM project_automation_drafts'),
    repositories().then(data=>({data})).catch(error=>({
      error:error instanceof HttpError?error.message:'GitHub repository inventory is unavailable.'
    }))
  ]);
  const draftStates=new Map(drafts.map(row=>[row.repository.toLowerCase(),row.status]));
  const linked=new Set(projects.map(row=>repoKey(row.github_url)).filter(Boolean));
  const metrics={websiteProjects:projects.length,githubRepos:null,added:null,pending:null,withDraft:null,withoutDraft:null};
  if(!remote.data)return {metrics,pending:[],githubError:remote.error};
  const {repositories:eligible,publicRepos}=remote.data;
  const pending=eligible.filter(repo=>!linked.has(repo.repository.toLowerCase())).map(repo=>({
    ...repo,draftStatus:draftStates.get(repo.repository.toLowerCase())??null
  }));
  const withDraft=pending.filter(repo=>repo.draftStatus==='pending').length;
  return {
    metrics:{...metrics,githubRepos:publicRepos.size,added:[...linked].filter(repo=>publicRepos.has(repo)).length,
      pending:pending.length,withDraft,withoutDraft:pending.length-withDraft},
    pending,githubError:null
  };
}
