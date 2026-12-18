import { saveMedia } from '../../../../lib/local-media-storage.mjs';
import { createHash } from 'node:crypto';
import { assertWritable, body, handle, HttpError, query } from '../../../../lib/db.mjs';
import { dialectSql } from '../../../../lib/dialect-sql.mjs';
import { automationAuth, ingestAutomation } from '../../../../lib/project-automation.mjs';
import { saveImageUpload } from '../../../../lib/image-upload.mjs';
import {isLocalMaster} from '../../../../lib/master-dashboard.mjs';
import {saveLocalProjectImage} from '../../../../lib/project-media.mjs';
import {z} from 'zod';
import {githubRepository} from '../../../../lib/github-import.mjs';
import {discoverRepositories} from '../../../../lib/github-discovery.mjs';
import {inspectGithub} from '../../../../lib/github-inspection.mjs';
export const runtime='nodejs';
export async function GET(request) {
  return handle(async()=>{
    automationAuth(request);
    const search=new URL(request.url).searchParams;
    if(search.get('action')==='discover')return Response.json(await discoverRepositories(search),{headers:{'Cache-Control':'no-store'}});
    const rows=await query(dialectSql("SELECT repository,revision,status,payload,provenance,JSON_UNQUOTE(JSON_EXTRACT(provenance,'$.cover_status')) AS cover_status FROM project_automation_drafts","SELECT repository,revision,status,payload,provenance,(provenance::jsonb ->> 'cover_status') AS cover_status FROM project_automation_drafts"));
    for(const row of rows){
      if(['pending','published'].includes(row.status)){
        row.project=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
        row.provenance=typeof row.provenance==='string'?JSON.parse(row.provenance):row.provenance;
      }else delete row.provenance;
      delete row.payload;
    }
    return Response.json({data:rows},{headers:{'Cache-Control':'no-store'}});
  });
}
export async function POST(request) {
  return handle(async()=>{
    automationAuth(request);assertWritable();
    if (/^(application\/octet-stream|image\/)/i.test(request.headers.get('content-type') || '')) {
      if(!process.env.MEDIA_STORAGE_ROOT&&!isLocalMaster())throw new HttpError(503,'Media storage is not configured.');
      const url = await saveImageUpload(request, async bytes => {
        if (!process.env.MEDIA_STORAGE_ROOT) return saveLocalProjectImage(bytes);
        const media = await saveMedia(bytes, 'projects');
        return '/api/media/projects/' + media.filename;
      });
      return Response.json({url});
    }
    const input=await body(request);
    if(input?.action==='inspect'){
      const {url}=z.object({action:z.literal('inspect'),url:z.string().max(2048)}).strict().parse(input);
      if(githubRepository(url).owner.toLowerCase()!==process.env.PROJECT_GITHUB_OWNER?.toLowerCase())throw new HttpError(403,'Repository owner is not allowed.');
      return Response.json(await inspectGithub(url),{headers:{'Cache-Control':'no-store'}});
    }
    return Response.json(await ingestAutomation(input));
  });
}
