import { body, handle } from '../../../../lib/db.mjs';
import { feedAuth, saveSnapshot } from '../../../../lib/control-feed.mjs';
import {ingestFraming} from '../../../../lib/v7-framing.mjs';
export const runtime = 'nodejs';
export async function POST(request) {
  return handle(async () => {
    feedAuth(request);
    const input=await body(request,3_000_000);
    if(input.kind==='gaming_v7_framing')return Response.json(await ingestFraming(input),{headers:{'Cache-Control':'no-store'}});
    await saveSnapshot(input);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  });
}
