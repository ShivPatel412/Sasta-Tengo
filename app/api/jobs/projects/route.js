import { saveMedia } from '../../../../lib/local-media-storage.mjs';
import { createHash } from 'node:crypto';
import { assertWritable, body, handle, HttpError, query } from '../../../../lib/db.mjs';
import { automationAuth, ingestAutomation } from '../../../../lib/project-automation.mjs';
import { imageExtension } from '../../../../lib/media.mjs';
import {isLocalMaster} from '../../../../lib/master-dashboard.mjs';
import {saveLocalProjectImage} from '../../../../lib/project-media.mjs';
import {z} from 'zod';
import {githubRepository} from '../../../../lib/github-import.mjs';
import {inspectGithub} from '../../../../lib/github-inspection.mjs';
export const runtime='nodejs';
export async function GET(request) {
  return handle(async()=>{
    automationAuth(request);
    const rows=await query("SELECT repository,revision,status,payload,provenance,JSON_UNQUOTE(JSON_EXTRACT(provenance,'$.cover_status')) AS cover_status FROM project_automation_drafts");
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
    if(request.headers.get('content-type')==='application/octet-stream') {
      if(!process.env.MEDIA_STORAGE_ROOT&&!isLocalMaster())throw new HttpError(503,'Media storage is not configured.');
      const reader=request.body?.getReader();if(!reader)throw new HttpError(400,'Image required.');
      const chunks=[];let size=0;
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4000000){await reader.cancel();throw new HttpError(413,'Images must be under 4 MB.');}chunks.push(value);}
      const bytes=Buffer.concat(chunks),extension=imageExtension(bytes);
      if(!extension)throw new HttpError(422,'Use a real JPEG, PNG, GIF or WebP image.');
      if(process.env.MEDIA_STORAGE_ROOT){
        const media = await saveMedia(bytes, 'projects');
        return Response.json({
          url: '/api/media/projects/' + media.filename
        });
      }

      if(isLocalMaster()){
        return Response.json({
          url: await saveLocalProjectImage(bytes)
        });
      }

      throw new HttpError(503,'Media storage is not configured.');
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
