import {createHash,createHmac,randomUUID} from 'node:crypto';
import {query,transaction,HttpError} from './db.mjs';
import {dialectSql,isPg} from './dialect-sql.mjs';
import sharp from 'sharp';
const hash=value=>createHash('sha256').update(value).digest('hex');
export const SHA=/^[a-f0-9]{64}$/;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const parse=value=>typeof value==='string'?JSON.parse(value):value;
export const canonical=value=>{
 if(value===null||typeof value!=='object')return JSON.stringify(value).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 if(Array.isArray(value))return '['+value.map(canonical).join(', ')+']';
 return '{'+Object.keys(value).sort().map(k=>canonical(k)+': '+canonical(value[k])).join(', ')+'}';
};
export const digest=value=>hash(canonical(value));
const CHECKS=['source_verified','timeline_verified','previews_complete','preview_hashes_verified','framing_geometry_valid','facecam_sampled_visible'];
const STATES=['APPROVED','REJECTED','CHANGES_REQUESTED','REVOKED'];
function require(value,message){if(!value)throw new HttpError(422,message);}
export function cleanDossier(value){
 require(value?.schema==='v7-candidate-framing-draft-v1'&&value.mode==='real','Real framing dossier required.');
 require(SHA.test(value.source_sha256)&&SHA.test(value.timeline_sha256)&&SHA.test(value.preview_evidence_sha256)&&SHA.test(value.revision_digest),'Invalid source/revision/timeline/evidence identity.');
 require(ID.test(value.candidate_id)&&ID.test(value.revision_id),'Invalid candidate or revision.');
 require(value.interval&&Number.isSafeInteger(value.interval.start_ms)&&value.interval.start_ms>=0&&Number.isSafeInteger(value.interval.end_ms)&&value.interval.end_ms>value.interval.start_ms,'Invalid reviewed interval.');
 require(value.interval.end_ms-value.interval.start_ms>=45000&&value.interval.end_ms-value.interval.start_ms<=60000,'Framing interval must be45–60seconds.');
 require(Array.isArray(value.source_dimensions)&&value.source_dimensions.length===2&&value.source_dimensions.every(x=>Number.isInteger(x)&&x>0),'Source dimensions missing.');
 require(Array.isArray(value.alternatives)&&value.alternatives.length>0&&value.alternatives.length<=12,'Framing alternatives required.');
 const ids=new Set();
 for(const alt of value.alternatives){
  require(ID.test(alt.id)&&!ids.has(alt.id)&&SHA.test(alt.framing_sha256),'Invalid framing alternative.');
  ids.add(alt.id);
  require(alt.framing?.source_sha256===value.source_sha256&&digest(alt.framing)===alt.framing_sha256,'Alternative framing digest mismatch.');
  require(Array.isArray(alt.warnings)&&alt.warnings.every(x=>typeof x==='string'&&x.length<=200),'Invalid framing warnings.');
  require(typeof alt.render_supported==='boolean','Renderer support must be explicit.');
  if(alt.render_supported){
   const c=alt.framing.gameplay_crop;
   require(Array.isArray(c)&&c.length===4&&c.every(Number.isInteger)&&c[0]>=0&&c[1]>=0&&c[2]>0&&c[3]>0&&c[0]+c[2]<=value.source_dimensions[0]&&c[1]+c[3]<=value.source_dimensions[1],'Invalid crop coordinates.');
   require(Math.abs((c[2]/c[3])/(1080/1344)-1)<=.01,'Gameplay crop would stretch.');
   require(alt.framing.facecam_required===true&&Array.isArray(alt.framing.facecam_regions)&&alt.framing.facecam_regions.length>0,'Required facecam missing.');
   for(const region of alt.framing.facecam_regions){
    require(['left','right'].includes(region.side),'Invalid facecam side.');
    for(const b of [region.source_box,...(region.search_boxes||[])])require(Array.isArray(b)&&b.length===4&&b.every(Number.isInteger)&&b[0]>=0&&b[1]>=0&&b[2]>0&&b[3]>0&&b[0]+b[2]<=value.source_dimensions[0]&&b[1]+b[3]<=value.source_dimensions[1],'Facecam geometry outside source.');
   }
  }
 }
 require(Array.isArray(value.samples)&&value.samples.length===4&&new Set(value.samples.map(x=>x.label)).size===4,'Opening/setup/payoff/ending previews required.');
 for(const sample of value.samples){
  require(['opening','setup','payoff','ending'].includes(sample.label)&&Number.isSafeInteger(sample.at_ms)&&value.interval.start_ms<=sample.at_ms&&sample.at_ms<value.interval.end_ms,'Invalid preview timestamp.');
  require(SHA.test(sample.source_asset?.asset_id)&&sample.source_asset.sha256===sample.source_asset.asset_id,'Invalid source preview asset.');
  for(const alt of value.alternatives)require(SHA.test(sample.preview_assets?.[alt.id]?.asset_id)&&sample.preview_assets[alt.id].sha256===sample.preview_assets[alt.id].asset_id,'Missing associated crop preview.');
 }
 require(Number.isFinite(value.quality_score)&&value.quality_score>=80&&value.quality_score<=100&&Number.isFinite(value.confidence)&&value.confidence>=.8&&value.confidence<=1,'Scoring-qualified candidate required.');
 require(digest(value.samples)===value.preview_evidence_sha256,'Preview evidence digest mismatch.');
 require(value.status==='PENDING_REVIEW'&&value.production_allowed===false,'Dossier ingestion cannot approve production.');
 require(value.continuous_visibility_proven===false,'Sparse previews cannot prove continuous visibility.');
 return value;
}
export function assetsFor(dossier){
 return [...new Set(dossier.samples.flatMap(s=>[s.source_asset.asset_id,...Object.values(s.preview_assets).map(a=>a.asset_id)]))];
}
export function decision(dossier,head,latest,actor,input,now=new Date().toISOString()){
 if(!actor?.id||actor.role!=='admin')throw new HttpError(403,'Authenticated reviewer permission required.');
 require(UUID.test(input.idempotency_key)&&STATES.includes(input.status),'Invalid review action.');
 require(input.source_sha256===dossier.source_sha256&&input.candidate_id===dossier.candidate_id&&input.revision_id===dossier.revision_id&&input.revision_digest===dossier.revision_digest&&input.dossier_digest===digest(dossier),'Review identity changed.');
 if(!head||head.revision_id!==dossier.revision_id||head.revision_digest!==dossier.revision_digest)throw new HttpError(409,'Revision changed. Refresh this candidate.');
 if(input.expected_event_sequence!==Number(latest?.sequence||0))throw new HttpError(409,'Review changed. Refresh this candidate.');
 require(typeof input.notes==='string'&&input.notes.length<=2000,'Review notes exceed limit.');
 const alt=dossier.alternatives.find(a=>a.id===input.alternative_id);
 require(alt,'Select a framing alternative.');
 if(input.status==='APPROVED'){
  require(head.status==='APPROVED_FOR_PRODUCTION','Reconciliation revision is not approved for production.');
  require(CHECKS.every(k=>dossier.mandatory_checks?.[k]===true),'Mandatory preview/evidence checks are incomplete.');
  require(alt.render_supported&&input.full_interval_reviewed===true,'Review the full interval and choose a supported crop.');
 }
 return {schema:'v7-candidate-framing-approval-v1',event_id:randomUUID(),idempotency_key:input.idempotency_key,
  previous_event_id:latest?.event_id||null,reviewer_id:String(actor.id),reviewer_role:'admin',approved_at:now,
  source_sha256:dossier.source_sha256,candidate_id:dossier.candidate_id,revision_id:dossier.revision_id,revision_digest:dossier.revision_digest,
  timeline_sha256:dossier.timeline_sha256,framing_sha256:alt.framing_sha256,preview_evidence_sha256:dossier.preview_evidence_sha256,
  reviewed_interval:dossier.interval,status:input.status,notes:input.notes,alternative_id:alt.id,
  dossier_digest:digest(dossier),full_interval_reviewed:input.full_interval_reviewed===true,
  public_publishing_authorized:false,editorial_approval_granted:false};
}
export function publicDossier(dossier,head,latest){
 const stale=!head||head.revision_id!==dossier.revision_id||head.revision_digest!==dossier.revision_digest||latest?.dossier_digest&&latest.dossier_digest!==digest(dossier);
 return {...dossier,dossier_digest:digest(dossier),active_revision:head||null,last_event_sequence:Number(latest?.sequence||0),
  current_status:stale?'STALE':latest?.status||'PENDING_REVIEW',
  approval_eligible:!stale&&head?.status==='APPROVED_FOR_PRODUCTION'&&CHECKS.every(k=>dossier.mandatory_checks?.[k]===true)};
}
export async function validatePreviewBytes(bytes,mime){
 try{
  const image=await sharp(bytes,{limitInputPixels:16777216}).metadata();
  require((mime==='image/jpeg'?image.format==='jpeg':image.format==='png')&&image.width>0&&image.height>0&&image.width*image.height<=16777216,'Invalid preview image dimensions.');
 }catch(error){if(error instanceof HttpError)throw error;throw new HttpError(422,'Invalid preview image bytes.');}
}
export async function ingestFraming(input){
 const pg=isPg();
 require(input?.kind==='gaming_v7_framing','Unknown framing payload.');
 if(input.operation==='asset'){
  require(SHA.test(input.asset_id)&&['image/jpeg','image/png'].includes(input.mime),'Invalid preview asset.');
  require(typeof input.data_base64==='string'&&input.data_base64.length<=2800000,'Preview asset too large.');
  const bytes=Buffer.from(input.data_base64,'base64');
  require(bytes.length>0&&bytes.length<=2000000&&hash(bytes)===input.asset_id,'Preview asset digest mismatch.');
  require(input.mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216:bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'Invalid preview image bytes.');
  await validatePreviewBytes(bytes,input.mime);
  await query(dialectSql('INSERT IGNORE INTO next_v7_framing_assets (asset_id,mime,bytes,created_at) VALUES (?,?,?,UTC_TIMESTAMP())','INSERT INTO next_v7_framing_assets (asset_id,mime,bytes,created_at) VALUES ($1,$2,$3,CURRENT_TIMESTAMP) ON CONFLICT (asset_id) DO NOTHING'),[input.asset_id,input.mime,bytes]);
  return {ok:true,asset_id:input.asset_id,production_activated:false};
 }
 if(input.operation==='revision'){
  const r=input.revision;
  require(SHA.test(r?.source_sha256)&&ID.test(r.revision_id)&&SHA.test(r.revision_digest)&&['DRAFT_REVIEW_REQUIRED','APPROVED_FOR_PRODUCTION'].includes(r.status),'Invalid reconciliation revision.');
  return transaction(async connection=>{
   const run=(sql,values)=>query(sql,values,connection);
   const [head]=await run(dialectSql('SELECT * FROM next_v7_framing_heads WHERE source_sha256=? FOR UPDATE','SELECT * FROM next_v7_framing_heads WHERE source_sha256=$1 FOR UPDATE'),[r.source_sha256]);
   if(head&&head.revision_id===r.revision_id&&head.revision_digest===r.revision_digest&&head.status===r.status)return {ok:true,duplicate:true};
   if((head?.revision_digest||null)!==(input.expected_previous_revision_digest||null))throw new HttpError(409,'Concurrent revision update.');
   if(head&&head.revision_id===r.revision_id&&head.revision_digest!==r.revision_digest)throw new HttpError(409,'Revision content is immutable.');
   await run(dialectSql('INSERT INTO next_v7_framing_heads (source_sha256,revision_id,revision_digest,status,updated_at) VALUES (?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE revision_id=VALUES(revision_id),revision_digest=VALUES(revision_digest),status=VALUES(status),updated_at=VALUES(updated_at)','INSERT INTO next_v7_framing_heads (source_sha256,revision_id,revision_digest,status,updated_at) VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP) ON CONFLICT (source_sha256) DO UPDATE SET revision_id=EXCLUDED.revision_id,revision_digest=EXCLUDED.revision_digest,status=EXCLUDED.status,updated_at=EXCLUDED.updated_at'),[r.source_sha256,r.revision_id,r.revision_digest,r.status]);
   return {ok:true,production_activated:false};
  });
 }
 if(input.operation==='dossier'){
  const d=cleanDossier(input.dossier),key=digest(d);
  return transaction(async connection=>{
   const run=(sql,values)=>query(sql,values,connection);
   const [head]=await run(dialectSql('SELECT * FROM next_v7_framing_heads WHERE source_sha256=? FOR UPDATE','SELECT * FROM next_v7_framing_heads WHERE source_sha256=$1 FOR UPDATE'),[d.source_sha256]);
   if(!head||head.revision_id!==d.revision_id||head.revision_digest!==d.revision_digest)throw new HttpError(409,'Dossier does not match current revision.');
   const keys=assetsFor(d),placeholders=keys.map((_,i)=>pg?`$${i+1}`:'?').join(',');
   const assets=await run('SELECT asset_id FROM next_v7_framing_assets WHERE asset_id IN ('+placeholders+')',keys);
   require(assets.length===keys.length,'Preview assets are incomplete.');
   const [old]=await run(dialectSql('SELECT dossier_digest FROM next_v7_framing_candidates WHERE source_sha256=? AND revision_id=? AND candidate_id=? FOR UPDATE','SELECT dossier_digest FROM next_v7_framing_candidates WHERE source_sha256=$1 AND revision_id=$2 AND candidate_id=$3 FOR UPDATE'),[d.source_sha256,d.revision_id,d.candidate_id]);
   if(old?.dossier_digest===key)return {ok:true,duplicate:true,dossier_digest:key};
   if((old?.dossier_digest||null)!==(input.expected_previous_dossier_digest||null))throw new HttpError(409,'Concurrent framing draft update.');
   await run(dialectSql('INSERT IGNORE INTO next_v7_framing_dossiers (dossier_digest,source_sha256,revision_id,candidate_id,payload,created_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())','INSERT INTO next_v7_framing_dossiers (dossier_digest,source_sha256,revision_id,candidate_id,payload,created_at) VALUES ($1,$2,$3,$4,$5,CURRENT_TIMESTAMP) ON CONFLICT (dossier_digest) DO NOTHING'),[key,d.source_sha256,d.revision_id,d.candidate_id,JSON.stringify(d)]);
   await run(dialectSql('INSERT INTO next_v7_framing_candidates (source_sha256,revision_id,candidate_id,dossier_digest,event_sequence) VALUES (?,?,?,?,0) ON DUPLICATE KEY UPDATE dossier_digest=VALUES(dossier_digest)','INSERT INTO next_v7_framing_candidates (source_sha256,revision_id,candidate_id,dossier_digest,event_sequence) VALUES ($1,$2,$3,$4,0) ON CONFLICT (source_sha256,revision_id,candidate_id) DO UPDATE SET dossier_digest=EXCLUDED.dossier_digest'),[d.source_sha256,d.revision_id,d.candidate_id,key]);
   return {ok:true,dossier_digest:key,production_activated:false};
  });
 }
 throw new HttpError(422,'Unknown framing operation.');
}
export function framingCursor(candidate,source){return 'v1.'+Buffer.from(JSON.stringify([candidate,source])).toString('base64url');}
export function parseFramingCursor(after){
 if(!after)return ['', ''];
 if(typeof after!=='string'||after.length>512)throw new HttpError(422,'Invalid review cursor.');
 if(!after.startsWith('v1.')){if(!ID.test(after))throw new HttpError(422,'Invalid review cursor.');return [after,'~'];}
 try{const value=JSON.parse(Buffer.from(after.slice(3),'base64url').toString('utf8'));if(!Array.isArray(value)||value.length!==2||!ID.test(value[0])||!SHA.test(value[1]))throw Error();return value;}
 catch{throw new HttpError(422,'Invalid review cursor.');}
}
export async function listFraming({source,after='',limit=12}={}){
 const pg=isPg();
 if(source&&!SHA.test(source))throw new HttpError(422,'Invalid source.');
 const size=Math.max(1,Math.min(24,Math.floor(Number(limit)||12)));
 const [candidateCursor,sourceCursor]=parseFramingCursor(after);
 const values=[candidateCursor,candidateCursor,sourceCursor];
 let where=pg?'(c.candidate_id>$1 OR (c.candidate_id=$2 AND c.source_sha256>$3))':'(c.candidate_id>? OR (c.candidate_id=? AND c.source_sha256>?))';
 if(source){where+=pg?' AND c.source_sha256=$4':' AND c.source_sha256=?';values.push(source);}
 const rows=await query('SELECT d.payload,c.event_sequence,h.revision_id AS active_revision_id,h.revision_digest AS active_revision_digest,h.status AS revision_status,e.payload AS event_payload FROM next_v7_framing_candidates c JOIN next_v7_framing_dossiers d ON d.dossier_digest=c.dossier_digest JOIN next_v7_framing_heads h ON h.source_sha256=c.source_sha256 LEFT JOIN next_v7_framing_events e ON e.sequence=c.event_sequence WHERE '+where+' AND c.revision_id=h.revision_id ORDER BY c.candidate_id,c.source_sha256 LIMIT '+(size+1),values);
 const has_more=rows.length>size;
 return {candidates:rows.slice(0,size).map(row=>publicDossier(parse(row.payload),{revision_id:row.active_revision_id,revision_digest:row.active_revision_digest,status:row.revision_status},row.event_payload?{...parse(row.event_payload),sequence:Number(row.event_sequence)}:null)),
  has_more,next_cursor:has_more?framingCursor(parse(rows[size-1].payload).candidate_id,parse(rows[size-1].payload).source_sha256):null,updated_at:new Date().toISOString()};
}
export async function recordDecision(actor,input){
 const pg=isPg();
 return transaction(async connection=>{
  const run=(sql,values)=>query(sql,values,connection);
  const [head]=await run(dialectSql('SELECT * FROM next_v7_framing_heads WHERE source_sha256=? FOR UPDATE','SELECT * FROM next_v7_framing_heads WHERE source_sha256=$1 FOR UPDATE'),[input.source_sha256]);
  const [candidate]=await run(dialectSql('SELECT * FROM next_v7_framing_candidates WHERE source_sha256=? AND revision_id=? AND candidate_id=? FOR UPDATE','SELECT * FROM next_v7_framing_candidates WHERE source_sha256=$1 AND revision_id=$2 AND candidate_id=$3 FOR UPDATE'),[input.source_sha256,input.revision_id,input.candidate_id]);
  if(!candidate)throw new HttpError(404,'Candidate not found.');
  const [stored]=await run(dialectSql('SELECT payload FROM next_v7_framing_dossiers WHERE dossier_digest=?','SELECT payload FROM next_v7_framing_dossiers WHERE dossier_digest=$1'),[candidate.dossier_digest]);
  const d=parse(stored.payload);
  if(!head||head.revision_id!==d.revision_id||head.revision_digest!==d.revision_digest)throw new HttpError(409,'Revision changed. Refresh this candidate.');
  const [existing]=await run(dialectSql('SELECT payload,sequence FROM next_v7_framing_events WHERE idempotency_key=?','SELECT payload,sequence FROM next_v7_framing_events WHERE idempotency_key=$1'),[input.idempotency_key]);
  if(existing){
   const event=parse(existing.payload);
   if(event.reviewer_id!==String(actor.id)||event.dossier_digest!==input.dossier_digest||event.status!==input.status||event.alternative_id!==input.alternative_id||event.notes!==input.notes||event.full_interval_reviewed!==(input.full_interval_reviewed===true))throw new HttpError(409,'This request ID was used for another decision.');
   return {...event,sequence:Number(existing.sequence),duplicate:true};
  }
  const [previous]=candidate.event_sequence?await run(dialectSql('SELECT payload FROM next_v7_framing_events WHERE sequence=?','SELECT payload FROM next_v7_framing_events WHERE sequence=$1'),[candidate.event_sequence]):[];
  const event=decision(d,head,previous?{...parse(previous.payload),sequence:Number(candidate.event_sequence)}:null,{id:actor.id,role:'admin'},input);
  const saved=await run(dialectSql('INSERT INTO next_v7_framing_events (event_id,idempotency_key,source_sha256,revision_id,candidate_id,payload,created_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP())','INSERT INTO next_v7_framing_events (event_id,idempotency_key,source_sha256,revision_id,candidate_id,payload,created_at) VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP) RETURNING sequence'),[event.event_id,event.idempotency_key,event.source_sha256,event.revision_id,event.candidate_id,JSON.stringify(event)]);
  const sequence=pg?Number(saved[0]?.sequence):Number(saved.insertId);
  await run(dialectSql('UPDATE next_v7_framing_candidates SET event_sequence=? WHERE source_sha256=? AND revision_id=? AND candidate_id=?','UPDATE next_v7_framing_candidates SET event_sequence=$1 WHERE source_sha256=$2 AND revision_id=$3 AND candidate_id=$4'),[sequence,event.source_sha256,event.revision_id,event.candidate_id]);
  return {...event,sequence,production_activated:false};
 });
}
export async function previewAsset(assetId){
 if(!SHA.test(assetId))throw new HttpError(404,'Preview not found.');
 const [row]=await query(dialectSql('SELECT mime,bytes FROM next_v7_framing_assets WHERE asset_id=?','SELECT mime,bytes FROM next_v7_framing_assets WHERE asset_id=$1'),[assetId]);
 if(!row)throw new HttpError(404,'Preview not found.');
 return row;
}
export async function approvalExport(source,after=0,secret=process.env.CONTROL_ROOM_PUSH_KEY){
 require(SHA.test(source),'Source identity required.');
 require(Number.isSafeInteger(Number(after))&&Number(after)>=0,'Invalid approval cursor.');
 require(secret?.length>=32,'Approval export authentication unavailable.');
 return transaction(async connection=>{
 const run=(sql,values)=>query(sql,values,connection);
 const [head]=await run(dialectSql('SELECT * FROM next_v7_framing_heads WHERE source_sha256=? FOR UPDATE','SELECT * FROM next_v7_framing_heads WHERE source_sha256=$1 FOR UPDATE'),[source]);
 const events=await run(dialectSql('SELECT sequence,payload FROM next_v7_framing_events WHERE source_sha256=? AND sequence>? ORDER BY sequence LIMIT 501','SELECT sequence,payload FROM next_v7_framing_events WHERE source_sha256=$1 AND sequence>$2 ORDER BY sequence LIMIT 501'),[source,Math.max(0,Number(after)||0)]);
 const has_more=events.length>500,selected=events.slice(0,500);
 const rows=head?await run(dialectSql('SELECT d.payload FROM next_v7_framing_candidates c JOIN next_v7_framing_dossiers d ON d.dossier_digest=c.dossier_digest WHERE c.source_sha256=? AND c.revision_id=? ORDER BY c.candidate_id','SELECT d.payload FROM next_v7_framing_candidates c JOIN next_v7_framing_dossiers d ON d.dossier_digest=c.dossier_digest WHERE c.source_sha256=$1 AND c.revision_id=$2 ORDER BY c.candidate_id'),[source,head.revision_id]):[];
 const [high]=await run(dialectSql('SELECT COALESCE(MAX(sequence),0) AS high FROM next_v7_framing_events WHERE source_sha256=?','SELECT COALESCE(MAX(sequence),0) AS high FROM next_v7_framing_events WHERE source_sha256=$1'),[source]);
 const data={schema:'v7-framing-approval-snapshot-v1',source_sha256:source,active_revision:head?{revision_id:head.revision_id,revision_digest:head.revision_digest,status:head.status}:null,
  generated_at:new Date().toISOString(),after_cursor:Number(after),event_sequence:Number(high.high),events:selected.map(row=>({...parse(row.payload),sequence:Number(row.sequence)})),
  dossiers:rows.map(row=>parse(row.payload)),has_more,next_cursor:has_more?Number(selected.at(-1).sequence):Number(high.high)};
 const bytes=Buffer.from(JSON.stringify(data),'utf8');
 return {schema:'v7-framing-approval-export-v1',payload_base64:bytes.toString('base64'),sha256:hash(bytes),signature:createHmac('sha256',secret).update(bytes).digest('hex')};
 });
}

