import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { database } from './lib/db.mjs';

const db = database();
const base = process.env.APP_ORIGIN;
const machine = { authorization: 'Bearer ' + process.env.PROJECT_AUTOMATION_KEY };
const cron = { authorization: 'Bearer ' + process.env.CRON_SECRET };
const owner = 'owner@example.invalid';
const password = 'Synthetic Phase 4 admin login';
const stamp = '2026-01-01';
const count = async sql => Number((await db.query(sql))[0][0].n);
async function call(path, status, { method = 'GET', headers = {}, data, raw } = {}) {
  const body = raw ?? (data === undefined ? undefined : JSON.stringify(data));
  const response = await fetch(base + path, {
    method, headers: { origin: base, ...(body && { 'content-type': 'application/json' }), ...headers }, body,
  });
  assert.equal(response.status, status, path + ' ' + method);
  return response;
}
const post = (path, status, data, headers) => call(path, status, { method: 'POST', data, headers });
try {
  await db.execute('INSERT INTO users(id,name,email,password,created_at,updated_at) VALUES (1,?,?,?,?,?)',
    ['Synthetic Owner', owner, await bcrypt.hash(password, 4), stamp, stamp]);
  await db.query("INSERT INTO project_types(id,name,category,created_at,updated_at) VALUES (1,'Synthetic','Synthetic','2026-01-01','2026-01-01')");
  await db.query("INSERT INTO services(id,title,description,created_at,updated_at) VALUES (1,'Synthetic booking','Acceptance fixture','2026-01-01','2026-01-01')");
  await db.query('INSERT INTO next_booking_mutex(id) VALUES (1)');
  const jobs = '/api/jobs/projects';
  await call(jobs, 401);
  await post(jobs, 403, { action: 'inspect', url: 'https://github.com/unallowed/phase04' }, machine);
  await call('/api/v1/projects', 405, { method: 'DELETE' });
  const empty = await call('/api/v1/projects', 200);
  assert.match(empty.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await empty.json(), []);
  console.log('PASS method, machine authorization, owner scope, empty schema and no-store contract');

  const screenshots = JSON.parse(await readFile('/tmp/phase04-gallery.json', 'utf8'));
  const data = [];
  for (const encoded of screenshots) {
    const bytes = Buffer.from(encoded, 'base64');
    const send = async () => (await (await call(jobs, 200, { method: 'POST',
      headers: { ...machine, 'content-type': 'image/png' }, raw: bytes })).json()).url;
    const url = await send();
    assert.equal(await send(), url);
    const media = await call(url, 200);
    assert.match(media.headers.get('content-type'), /^image\/png/);
    assert.deepEqual(Buffer.from(await media.arrayBuffer()), bytes);
    data.push(url);
  }
  assert.notEqual(data[0], data[1]);
  console.log('PASS synthetic Sharp cover/gallery upload, exact retrieval, and content reuse');

  const live = 'https://fixture.example.invalid';
  const input = {
    repository: 'fixture/phase04', revision: 'a'.repeat(64), manual_approval: true,
    project: { title: 'Synthetic README project', description: 'Extracted synthetic repository metadata',
      category: 'Synthetic', poster: data[0], gallery: [data[1]], technologies: ['JavaScript'],
      github_url: 'https://github.com/fixture/phase04', live_url: live, order: 4 },
    provenance: { generated_at: '2026-01-01T00:00:00Z', text_model: 'synthetic', image_model: 'synthetic',
      screenshot_url: live, captured_at: '2026-01-01T00:00:00Z', warnings: [] },
  };
  const draft = await (await post(jobs, 200, input, machine)).json();
  assert.equal(draft.status, 'pending');
  const repeated = await (await post(jobs, 200, input, machine)).json();
  assert.equal(repeated.id, draft.id);
  assert.equal(await count('SELECT COUNT(*) n FROM project_automation_drafts'), 1);
  assert.equal(await count('SELECT COUNT(*) n FROM projects'), 0);
  await post('/api/admin/project-drafts/' + draft.id, 401, { action: 'publish', revision: input.revision }, machine);
  const login = await post('/api/admin/login', 200, { email: owner, password });
  const auth = { cookie: login.headers.get('set-cookie').split(';')[0] };
  await call('/api/admin/media-library',401);
  await call('/api/admin/media-library/summary',401);
  const rawImage=Buffer.from(screenshots[0],'base64');
  const uploaded=await (await call('/api/admin/upload?purpose=logo',200,{method:'POST',headers:{...auth,'content-type':'image/png'},raw:rawImage})).json();
  assert.match(uploaded.url,/^\/api\/media\/projects\/[a-f0-9]{64}\.webp$/);
  const filename=uploaded.url.split('/').at(-1);
  const listing=await (await call('/api/admin/media-library?search='+filename,200,{headers:auth})).json();
  assert.equal(listing.count,1);
  const detail=await (await call('/api/admin/media-library/'+filename,200,{headers:auth})).json();
  assert.equal(detail.variants.originals.length,1);
  assert.equal(detail.url,uploaded.url);
  const thumb=await call(detail.thumbnailUrl,200,{headers:auth});
  assert.match(thumb.headers.get('content-type'),/^image\/webp/);
  await call(detail.thumbnailUrl,401);
  await call('/api/admin/media-library/'+'f'.repeat(64)+'.jpg',404,{headers:auth});
  await call('/api/admin/media-library?limit=101',422,{headers:auth});
  await call('/api/admin/upload',403,{method:'POST',headers:{...auth,origin:'https://example.invalid','content-type':'image/png'},raw:rawImage});
  const summary=await (await call('/api/admin/media-library/summary',200,{headers:auth})).json();
  assert(summary.count>=1&&summary.totalBytes>0);
  console.log('PASS authenticated media inventory, optimized upload, details, thumbnail, summary and access controls');

  const exp = {title:'Synthetic Engineer',company:'Synthetic Company',logo:data[0],website:'https://example.invalid',location:'Synthetic',start_date:'2026-01-01',end_date:null,is_current:true,description:'Synthetic role',summary:'Synthetic',highlights:['Synthetic result'],technologies:['JavaScript'],order:1};
  await post('/api/admin/experiences',200,exp,auth);
  const createdExp=(await (await call('/api/v1/experience',200)).json())[0];
  assert(createdExp.id);
  const expPath='/api/admin/experiences/'+createdExp.id;
  await call(expPath,200,{method:'PUT',headers:auth,data:{...exp,title:'Synthetic Edited Engineer'}});
  const publicExp=await (await call('/api/v1/experience/'+createdExp.id,200)).json();
  assert.equal(publicExp.title,'Synthetic Edited Engineer');
  assert.equal(publicExp.logo,data[0]);
  await call(expPath,200,{method:'DELETE',headers:auth});
  await call('/api/v1/experience/'+createdExp.id,404);
  console.log('PASS experience CRUD, logo and immediate public API consistency');
  const drafts = await (await call('/api/admin/project-drafts', 200, { headers: auth })).json();
  assert.deepEqual(drafts.data[0].payload.gallery, [data[1]]);
  const review = '/api/admin/project-drafts/' + draft.id;
  await post(review, 409, { action: 'publish', revision: 'b'.repeat(64) }, auth);
  const published = await (await post(review, 200, { action: 'publish', revision: input.revision }, auth)).json();
  const project = await (await call('/api/v1/projects/' + published.project_id, 200)).json();
  assert.equal(project.title, input.project.title);
  assert.deepEqual(project.gallery_urls, [data[1]]);
  assert.equal(await count('SELECT COUNT(*) n FROM projects'), 1);
  console.log('PASS pending draft, duplicate prevention, owner approval, stale revision rejection, and isolated publication');

  const byCategory = await (await call('/api/v1/projects/category/Synthetic', 200)).json();
  assert.equal(byCategory.length, 1);
  assert.deepEqual(await (await call('/api/v1/projects/featured', 200)).json(), []);
  await call('/api/v1/projects/999', 404);
  const admin = await (await call('/api/admin/projects?page=1&search=Synthetic', 200, { headers: auth })).json();
  assert(Number(admin.count) === 1 && admin.data[0].title === input.project.title);
  console.log('PASS project filters, record absence and authenticated pagination contract');
  const changed = { ...input, revision: 'b'.repeat(64),
    project: { ...input.project, description: 'Synthetic synchronized metadata' } };
  const pending = await (await post(jobs, 200, changed, machine)).json();
  assert.equal(pending.id, draft.id);
  assert.equal(pending.status, 'pending');
  assert.equal((await (await call('/api/v1/projects/' + published.project_id, 200)).json()).description,
    input.project.description);
  await post(review, 409, { action: 'publish', revision: input.revision }, auth);
  const updated = await (await post(review, 200, { action: 'publish', revision: changed.revision }, auth)).json();
  assert.equal(updated.project_id, published.project_id);
  assert.equal((await (await call('/api/v1/projects/' + published.project_id, 200)).json()).description,
    changed.project.description);
  assert.equal(await count('SELECT COUNT(*) n FROM projects'), 1);
  console.log('PASS changed revision stays pending until approved and synchronizes the existing project');

  const form = { service: 'Synthetic website', projectType: 'Website', description: 'Synthetic brief',
    budget: 'Fixture', timeline: 'Fixture', fullName: 'Synthetic Applicant', email: 'applicant@example.invalid',
    phone: '5550100', country: 'Fixture', confirmed: true };
  await post('/api/v1/project-requests', 201, form);
  await post('/api/v1/project-requests', 422, { ...form, confirmed: false });
  await post('/api/v1/contacts', 201, { name: 'Synthetic lead', email: 'lead@example.invalid',
    subject: 'Synthetic subject', message: 'Synthetic message' });
  await post('/api/v1/appointments', 201, { client_name: 'Synthetic booking', client_email: 'booking@example.invalid',
    client_phone: '5550101', service_id: 1, appointment_date: new Date(Date.now() + 10 * 86400000).toISOString() });
  const rsvp = { request_id: randomUUID(), activities: ['Synthetic activity'], bottle: 'Synthetic choice' };
  assert.equal((await (await post('/api/submit-rsvp', 202, rsvp)).json()).duplicate, false);
  assert.equal((await (await post('/api/submit-rsvp', 202, rsvp)).json()).duplicate, true);
  await post('/api/submit-rsvp', 409, { ...rsvp, bottle: 'Changed fixture' });
  assert.equal(await count('SELECT COUNT(*) n FROM appointments'), 2);
  assert.equal(await count('SELECT COUNT(*) n FROM contacts'), 1);
  assert.equal(await count('SELECT COUNT(*) n FROM next_rsvps'), 1);
  assert.equal(await count('SELECT COUNT(*) n FROM next_mail_outbox WHERE sent_at IS NULL AND attempts=0'), 4);
  await call('/api/jobs/notifications', 401);
  assert.deepEqual(await (await call('/api/jobs/notifications', 200, { headers: cron })).json(), { delivered: 0 });
  assert.equal(await count('SELECT COUNT(*) n FROM next_mail_outbox WHERE sent_at IS NULL AND attempts=0'), 4);
  await call('/api/admin/forms', 401);
  const forms = await call('/api/admin/forms?search=Synthetic&page=1&stage=new', 200, { headers: auth });
  assert.match(forms.headers.get('cache-control'), /no-store/);
  const submissions = await forms.json();
  assert.equal(submissions.count, 3);
  assert.equal(submissions.page, 1);
  await call('/api/admin/forms?stage=invalid', 422, { headers: auth });
  console.log('PASS admin form retrieval enforces authorization, filtering and no-store');
  console.log('PASS forms and RSVP validation, real table writes, atomic outbox and paused notification job');

  const webhook = '/api/jobs/whatsapp-leads';
  const sender = '15550100100';
  const message_id = 'phase04-fixture-001';
  const claim = { action: 'claim', sender, message_id };
  await post(webhook, 401, claim);
  await post(webhook, 422, { ...claim, sender: 'invalid' }, machine);
  assert.equal((await (await post(webhook, 200, claim, machine)).json()).accepted, true);
  assert.equal((await (await post(webhook, 200, claim, machine)).json()).accepted, false);
  const upsert = { ...claim, action: 'upsert', status: 'opted_out', name: 'Synthetic lead' };
  assert.equal((await (await post(webhook, 200, upsert, machine)).json()).status, 'opted_out');
  assert.equal((await (await post(webhook, 200, upsert, machine)).json()).unchanged, true);
  assert.deepEqual(await (await call(webhook + '?sender=' + sender, 200, { headers: machine })).json(),
    { paused: true, status: 'opted_out' });
  assert.equal(await count('SELECT COUNT(*) n FROM shiv_whatsapp_leads'), 1);
  assert.equal(await count('SELECT COUNT(*) n FROM shiv_whatsapp_message_claims'), 1);
  const leads = await (await call('/api/admin/whatsapp-leads?status=opted_out&search=Synthetic&page=1', 200,
    { headers: auth })).json();
  assert.equal(leads.count, 1);
  assert.equal(leads.data[0].status, 'opted_out');
  console.log('PASS authenticated WhatsApp input, replay prevention, persisted leads and opt-out readback');
  // Exercise the new session management against the isolated database.
  await call('/api/admin/sessions',401);
  const rotated=await post('/api/admin/login',200,{email:owner,password},auth);
  const current={cookie:rotated.headers.get('set-cookie').split(';')[0]};
  await call('/api/admin/sessions',401,{headers:auth});
  const second=await post('/api/admin/login',200,{email:owner,password});
  const other={cookie:second.headers.get('set-cookie').split(';')[0]};
  const sessions=(await (await call('/api/admin/sessions',200,{headers:current})).json()).data;
  assert.equal(sessions.length,2);
  assert.equal(sessions.filter(s=>s.current).length,1);
  const target=sessions.find(s=>!s.current);
  await call('/api/admin/sessions/'+target.id,403,{method:'DELETE',headers:{...current,origin:'https://example.invalid'}});
  await call('/api/admin/sessions/'+sessions.find(s=>s.current).id,409,{method:'DELETE',headers:current});
  await call('/api/admin/sessions/'+target.id,200,{method:'DELETE',headers:current});
  await call('/api/admin/sessions',401,{headers:other});
  await call('/api/admin/sessions',200,{headers:current});
  await post('/api/admin/logout',200,{},current);
  await call('/api/admin/sessions',401,{headers:current});
  console.log('PASS real session rotation, listing, cross-origin rejection, scoped revocation and logout');
} finally {
  await db.end();
}
