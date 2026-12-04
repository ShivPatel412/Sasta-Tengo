import {after} from 'next/server.js';
import {GET as readPublic,POST as writePublic} from '../../../../lib/public-api.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const GET=readPublic;
export function POST(request,context){
  return writePublic(request,context,work=>after(work));
}
