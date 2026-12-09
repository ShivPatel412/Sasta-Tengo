import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';

import {
  createSalesLead,
  getSalesLead,
  updateSalesLead,
  listSalesLeads,
  moveSalesLead,
  salesPipelineStats,
  getSalesLeadSources,
  getSalesLeadActivity,
  convertSalesLead,
  searchSalesContacts,
  searchConvertibleSubmissions
} from '../lib/crm-sales-leads.mjs';

const host = process.env.SALES_TEST_HOST || 'md02-sales-mysql-test';
const database = process.env.SALES_TEST_DATABASE || 'md02_sales_test';
const password = process.env.SALES_TEST_PASSWORD;

assert.ok(host.startsWith('md02-') && !host.includes('master'), 'Isolated synthetic test host required');
assert.ok(database.startsWith('md02_'), 'Isolated synthetic test database required');
assert.ok(password, 'Synthetic test password required');

const pool = mysql.createPool({
  host,
  port:3306,
  user:'root',
  password,
  database,
  connectionLimit:4,
  dateStrings:true,
  supportBigNumbers:true,
  bigNumberStrings:true
});

const run = async (sql,values=[],connection=pool)=>{
  const [rows] = await connection.execute(sql,values);
  return rows;
};

const atomic = async work=>{
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch(error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const deps = {run,atomic};
const owner = {id:1};

let passed = 0;

function pass(label){
  passed++;
  console.log('PASS:',label);
}

try {
  const [db] = await run('SELECT DATABASE() AS name');
  assert.equal(db.name, database);
  pass('Disposable database identity');

  const [initial] = await run(
    'SELECT COUNT(*) AS total FROM next_crm_leads'
  );

  assert.equal(
    Number(initial.total),0,
    'Use a fresh isolated fixture database'
  );

  // Seed synthetic contacts & appointment fixtures
  const contactSub = await run(
    `INSERT INTO contacts (name,email,phone,subject,message,is_read,is_manual,lead_status,created_at,updated_at)
     VALUES ('Synthetic Submitter','sub@md02.invalid','+919999000111','Website Redesign','Original submission message',0,0,'new',UTC_TIMESTAMP(),UTC_TIMESTAMP())`
  );
  const contactSubId = String(contactSub.insertId);

  const manualContact = await run(
    `INSERT INTO contacts (name,email,phone,subject,message,is_read,is_manual,lead_status,created_at,updated_at)
     VALUES ('Manual Contact','manual@md02.invalid','+919999000222','','',1,1,'new',UTC_TIMESTAMP(),UTC_TIMESTAMP())`
  );
  const manualContactId = String(manualContact.insertId);

  const apptSub = await run(
    `INSERT INTO appointments (client_name,client_email,client_phone,notes,status,lead_status,created_at,updated_at)
     VALUES ('Synthetic Inquiry','inquiry@md02.invalid','+919999000333','Need SaaS dashboard','pending','new',UTC_TIMESTAMP(),UTC_TIMESTAMP())`
  );
  const apptSubId = String(apptSub.insertId);
  pass('Synthetic submission and contact fixtures inserted');

  const created = await createSalesLead({
    title:'Synthetic website project',
    category:'Web development',
    contact_id:manualContactId,
    estimated_value:'45000',
    expected_close_date:'2027-01-31'
  },owner,deps);

  assert.equal(created.version,1);
  assert.ok(created.id);
  pass('Real lead creation with contact association');

  const lead = await getSalesLead(created.id,run);

  assert.equal(lead.title,'Synthetic website project');
  assert.equal(lead.estimated_value,'45000.00');
  assert.equal(lead.currency,'INR');
  assert.equal(lead.stage,'new');
  assert.equal(lead.contact_id,manualContactId);
  assert.equal(lead.contact_name,'Manual Contact');
  pass('Lead database readback with contact summary');

  // Duplicate manual lead warning & confirmation
  await assert.rejects(
    createSalesLead({
      title:'Synthetic website project'
    },owner,deps),
    err=>err.status===409&&/similar or active/.test(err.message)
  );
  const dupConfirmed = await createSalesLead({
    title:'Synthetic website project',
    confirmDuplicate:true
  },owner,deps);
  assert.ok(dupConfirmed.id);
  pass('Duplicate manual lead warning and explicit confirmation');

  // Update & partial update preserving fields
  const updated = await updateSalesLead(
    created.id,{
      title:'Synthetic website project updated',
      contact_id:manualContactId,
      category:'Web development',
      priority:'high',
      stage:'qualified',
      estimated_value:'55000.00',
      currency:'USD',
      expected_close_date:'2027-01-31',
      version:1
    },owner,deps
  );
  assert.equal(updated.version,2);

  const partial = await updateSalesLead(
    created.id,{
      title:'Synthetic website project partial',
      version:2
    },owner,deps
  );
  assert.equal(partial.version,3);
  const afterPartial = await getSalesLead(created.id,run);
  assert.equal(afterPartial.category,'Web development');
  assert.equal(afterPartial.priority,'high');
  assert.equal(afterPartial.stage,'qualified');
  assert.equal(afterPartial.estimated_value,'55000.00');
  assert.equal(afterPartial.currency,'USD');
  assert.equal(afterPartial.contact_id,manualContactId);
  pass('Lead editing and partial update field preservation');

  const moved = await moveSalesLead(
    created.id,{
      stage:'proposal_sent',
      version:3
    },owner,deps
  );

  assert.equal(moved.version,4);
  assert.equal(moved.stage,'proposal_sent');
  pass('Pipeline stage movement');

  await assert.rejects(
    moveSalesLead(
      created.id,{
        stage:'won',
        version:1
      },owner,deps
    ),
    /Lead changed/
  );
  pass('Stale version rejection');

  // Concurrent optimistic stage update race
  const concurrentMoves = await Promise.allSettled([
    moveSalesLead(created.id,{stage:'negotiation',version:4},owner,deps),
    moveSalesLead(created.id,{stage:'won',version:4},owner,deps)
  ]);
  assert.equal(concurrentMoves.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(concurrentMoves.filter(r=>r.status==='rejected'&&r.reason?.status===409).length,1);
  pass('Concurrent optimistic update race check');

  const unchanged = await moveSalesLead(
    created.id,{
      stage:concurrentMoves.find(r=>r.status==='fulfilled').value.stage,
      version:5
    },owner,deps
  );

  assert.equal(unchanged.unchanged,true);
  assert.equal(unchanged.version,5);
  pass('Unchanged stage handling');

  // Searchable contact and submission lookups
  const foundContacts = await searchSalesContacts(new URL('http://localhost/?search=Manual'),run);
  assert.ok(foundContacts.data.some(c=>c.id===manualContactId));
  const foundSubs = await searchConvertibleSubmissions(new URL('http://localhost/?search=Redesign'),run);
  assert.ok(foundSubs.data.some(s=>s.resource==='contacts'&&s.record_id===contactSubId&&!s.converted_lead_id));
  pass('Searchable contact and submission lookups');

  // Successful submission-to-lead conversion
  const converted = await convertSalesLead({
    title:'Website redesign deal',
    resource:'contacts',
    record_id:contactSubId,
    estimated_value:'80000.00',
    currency:'INR'
  },owner,deps);
  assert.ok(converted.id);

  const sources = await getSalesLeadSources(converted.id,run);
  assert.equal(sources.length,1);
  assert.equal(sources[0].resource,'contacts');
  assert.equal(sources[0].record_id,contactSubId);
  assert.equal(sources[0].sender_email,'sub@md02.invalid');

  // Original contact submission message untouched
  const [origContact] = await run('SELECT subject, message FROM contacts WHERE id=?',[contactSubId]);
  assert.equal(origContact.message,'Original submission message');
  pass('Successful submission conversion and original reference preservation');

  // Duplicate submission conversion protection
  await assert.rejects(
    convertSalesLead({
      title:'Duplicate conversion attempt',
      resource:'contacts',
      record_id:contactSubId
    },owner,deps),
    err=>err.status===409&&/already linked/.test(err.message)
  );
  pass('Duplicate submission conversion rejection');

  // Concurrent conversion race on appointment submission
  const concurrentConverts = await Promise.allSettled([
    convertSalesLead({
      title:'SaaS dashboard A',
      resource:'appointments',
      record_id:apptSubId
    },owner,deps),
    convertSalesLead({
      title:'SaaS dashboard B',
      resource:'appointments',
      record_id:apptSubId
    },owner,deps)
  ]);
  assert.equal(concurrentConverts.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(concurrentConverts.filter(r=>r.status==='rejected'&&r.reason?.status===409).length,1);
  pass('Concurrent submission conversion race protection');

  // Transactional rollback check (conversion with non-existent contact_id fails after locking appointment)
  const [beforeRollback] = await run('SELECT COUNT(*) AS total FROM next_crm_leads');
  const [beforeSources] = await run('SELECT COUNT(*) AS total FROM next_crm_lead_sources');
  await assert.rejects(
    updateSalesLead(created.id,{
      title:'Should rollback',
      contact_id:'99999999',
      version:5
    },owner,deps),
    /Contact not found/
  );
  const rolledBackLead = await getSalesLead(created.id,run);
  assert.equal(rolledBackLead.version,5);
  assert.equal(rolledBackLead.title,'Synthetic website project partial');
  const [afterRollback] = await run('SELECT COUNT(*) AS total FROM next_crm_leads');
  const [afterSources] = await run('SELECT COUNT(*) AS total FROM next_crm_lead_sources');
  assert.equal(Number(afterRollback.total),Number(beforeRollback.total));
  assert.equal(Number(afterSources.total),Number(beforeSources.total));
  pass('Transactional rollback leaves database unchanged');

  const list = await listSalesLeads(
    new URL(
      'http://localhost/?search=Synthetic'
    ),run
  );

  assert.ok(list.count>=2);
  pass('Lead search and filtering');

  const stats = await salesPipelineStats(run);

  assert.equal(stats.total,4);
  pass('Real pipeline statistics');

  const activity = await getSalesLeadActivity(
    created.id,run
  );

  assert.equal(
    activity.filter(
      item=>item.event_type==='stage_changed'
    ).length,3
  );

  assert.ok(
    activity.some(
      item=>item.event_type==='lead_created'
    )
  );
  assert.ok(
    activity.some(
      item=>item.event_type==='lead_updated'
    )
  );
  pass('Persistent activity history');

  await assert.rejects(
    createSalesLead({
      title:'Invalid contact fixture',
      contact_id:'99999999'
    },owner,deps),
    /Contact not found/
  );

  pass('Missing contact rejection');

  await assert.rejects(
    convertSalesLead({
      title:'Missing submission fixture',
      resource:'contacts',
      record_id:'99999999'
    },owner,deps),
    /Original submission not found/
  );

  pass('Missing submission rejection');

  const final = await salesPipelineStats(run);
  assert.equal(final.total,4);

  pass('Rejected operations created no extra leads');

  console.log(`\n${passed}/${passed} database checks passed.`);
} finally {
  await pool.end();
}
