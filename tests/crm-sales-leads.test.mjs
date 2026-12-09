import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSalesLeadSchema,
  updateSalesLeadSchema,
  convertSalesLeadSchema,
  salesStageUpdateSchema,
  salesStages,
  salesPipelineStats,
  listSalesLeads,
  moveSalesLead,
  createSalesLead,
  updateSalesLead,
  convertSalesLead,
  searchSalesContacts,
  searchConvertibleSubmissions
} from '../lib/crm-sales-leads.mjs';

import {
  rateLimitBudget
} from '../lib/rate-limit.mjs';

const id = '12345678-1234-4234-8234-123456789012';

test('Sales lead defaults and money normalization are applied',()=>{
  const result = createSalesLeadSchema.parse({
    title:'Synthetic website project',
    estimated_value:'45000',
    currency:'usd'
  });

  assert.equal(result.stage,'new');
  assert.equal(result.priority,'normal');
  assert.equal(result.currency,'USD');
  assert.equal(result.estimated_value,'45000.00');
  assert.equal(result.confirmDuplicate,false);
  assert.equal(salesStages.length,8);
});

test('Invalid lead input and unsupported ISO currencies are rejected',()=>{
  for(const input of [
    {title:''},
    {title:'Test',stage:'invalid'},
    {title:'Test',priority:'invalid'},
    {title:'Test',estimated_value:'-500'},
    {title:'Test',estimated_value:'12.999'},
    {title:'Test',currency:'INVALID'},
    {title:'Test',currency:'ZZZ'},
    {title:'Test',contact_id:'0'},
    {title:'Test',owner_id:'1'},
    {title:'Test',expected_close_date:'2026-02-30'}
  ]){
    assert.equal(
      createSalesLeadSchema.safeParse(input).success,
      false
    );
  }
});

test('Lead update requires a valid version and does not default omitted fields',()=>{
  assert.equal(
    updateSalesLeadSchema.safeParse({
      title:'Test'
    }).success,false
  );

  const parsed = updateSalesLeadSchema.parse({
    title:'Test',version:1
  });
  assert.equal(parsed.stage,undefined);
  assert.equal(parsed.priority,undefined);
  assert.equal(parsed.currency,undefined);
  assert.equal(parsed.contact_id,undefined);
});

test('Partial lead update preserves existing fields unless explicitly cleared',async()=>{
  const updates=[];
  const run=async(sql,values)=>{
    if(sql.includes('SELECT * FROM next_crm_leads')){
      return [{
        id,
        contact_id:'5',
        title:'Original title',
        category:'Web app',
        stage:'qualified',
        priority:'high',
        estimated_value:'75000.00',
        currency:'USD',
        expected_close_date:'2027-02-01',
        version:2
      }];
    }
    if(sql.includes('SELECT id FROM contacts')){
      return [{id:5}];
    }
    if(sql.startsWith('\n      UPDATE next_crm_leads')||sql.includes('UPDATE next_crm_leads')){
      updates.push(values);
      return {affectedRows:1};
    }
    return {affectedRows:1};
  };

  const res = await updateSalesLead(
    id,
    {title:'Renamed title',version:2},
    {id:1},
    {run,atomic:work=>work({})}
  );
  assert.equal(res.version,3);
  assert.equal(updates[0][0],'5');
  assert.equal(updates[0][1],'Renamed title');
  assert.equal(updates[0][2],'Web app');
  assert.equal(updates[0][3],'qualified');
  assert.equal(updates[0][4],'high');
  assert.equal(updates[0][5],'75000.00');
  assert.equal(updates[0][6],'USD');
  assert.equal(updates[0][7],'2027-02-01');
});

test('Submission conversion validates source references',()=>{
  assert.equal(
    convertSalesLeadSchema.safeParse({
      title:'Test',
      resource:'contacts',
      record_id:'10'
    }).success,true
  );

  assert.equal(
    convertSalesLeadSchema.safeParse({
      title:'Test',
      resource:'users',
      record_id:'10'
    }).success,false
  );
});

test('Stage changes reject invalid stages and versions',()=>{
  assert.equal(
    salesStageUpdateSchema.safeParse({
      stage:'won',version:1
    }).success,true
  );

  assert.equal(
    salesStageUpdateSchema.safeParse({
      stage:'won',version:0
    }).success,false
  );

  assert.equal(
    salesStageUpdateSchema.safeParse({
      stage:'invalid',version:1
    }).success,false
  );
});

test('Pipeline statistics separate active and closed leads',async()=>{
  const run = async sql=>{
    if(sql.includes('SUM(')){
      return [
        {
          currency:'INR',
          stage:'new',
          estimated_value:'45000.00',
          valued_leads:1
        },
        {
          currency:'USD',
          stage:'new',
          estimated_value:'500.00',
          valued_leads:1
        }
      ];
    }

    return [
      {stage:'new',total:3},
      {stage:'qualified',total:2},
      {stage:'won',total:4},
      {stage:'lost',total:1},
      {stage:'on_hold',total:2}
    ];
  };

  const result = await salesPipelineStats(run);

  assert.equal(result.total,12);
  assert.equal(result.active,5);
  assert.equal(result.won,4);
  assert.equal(result.lost,1);
  assert.equal(result.on_hold,2);
  assert.equal(result.values.length,2);
});

test('Lead, contact, and submission search use parameterized SQL',async()=>{
  const calls=[];

  const run=async(sql,values)=>{
    calls.push({sql,values});

    if(sql.includes('COUNT(*)')){
      return [{total:0}];
    }

    return [];
  };

  const search="test' OR 1=1";
  const url=new URL('http://localhost/');
  url.searchParams.set('search',search);
  url.searchParams.set('page','2');

  const result=await listSalesLeads(url,run);
  await searchSalesContacts(url,run);
  await searchConvertibleSubmissions(url,run);

  assert.equal(result.page,2);
  assert.equal(result.count,0);

  for(const call of calls){
    assert.equal(call.sql.includes(search),false);
    assert.ok(call.values.includes(search));
  }
});

test('Duplicate manual lead emits 409 warning unless confirmed',async()=>{
  const run=async sql=>{
    if(sql.includes('FROM next_crm_leads')){
      return [{id,title:'Test',stage:'new'}];
    }
    return {affectedRows:1};
  };

  await assert.rejects(
    createSalesLead({title:'Test'},{id:1},{run,atomic:work=>work({})}),
    err=>err.status===409&&/similar or active sales lead/.test(err.message)
  );

  const confirmed=await createSalesLead(
    {title:'Test',confirmDuplicate:true},
    {id:1},
    {run,atomic:work=>work({})}
  );
  assert.ok(confirmed.id);
});

test('Stage movement rejects stale versions',async()=>{
  const run=async()=>[
    {stage:'new',version:2}
  ];

  await assert.rejects(
    moveSalesLead(
      id,
      {stage:'won',version:1},
      {id:1},
      {
        run,
        atomic:work=>work({})
      }
    ),
    /Lead changed/
  );
});

test('Unchanged stage does not create an activity event',async()=>{
  let calls=0;

  const run=async()=>{
    calls++;
    return [{stage:'new',version:1}];
  };

  const result=await moveSalesLead(
    id,
    {stage:'new',version:1},
    {id:1},
    {
      run,
      atomic:work=>work({})
    }
  );

  assert.equal(result.unchanged,true);
  assert.equal(calls,1);
});

test('Creating a lead checks contact existence',async()=>{
  const run=async()=>[];

  await assert.rejects(
    createSalesLead(
      {title:'Test',contact_id:'10'},
      {id:1},
      {
        run,
        atomic:work=>work({})
      }
    ),
    /Contact not found/
  );
});

test('Duplicate submission conversion is rejected',async()=>{
  const run=async sql=>{
    if(sql.includes('FROM contacts')){
      return [{id:10,is_manual:0}];
    }

    if(sql.includes('FROM next_crm_lead_sources')){
      return [{lead_id:id}];
    }

    throw new Error('Unexpected database mutation');
  };

  await assert.rejects(
    convertSalesLead(
      {
        title:'Test',
        resource:'contacts',
        record_id:'10'
      },
      {id:1},
      {
        run,
        atomic:work=>work({})
      }
    ),
    /already linked/
  );
});

test('Manual contacts cannot be converted as submissions',async()=>{
  const run=async()=>[
    {id:10,is_manual:1}
  ];

  await assert.rejects(
    convertSalesLead(
      {
        title:'Test',
        resource:'contacts',
        record_id:'10'
      },
      {id:1},
      {
        run,
        atomic:work=>work({})
      }
    ),
    /Manual contacts/
  );
});

test('Sales CRM rate limits preserve existing defaults',()=>{
  assert.equal(rateLimitBudget('crm-sales-read'),120);
  assert.equal(rateLimitBudget('crm-sales-write'),30);
  assert.equal(rateLimitBudget('crm-sales-stage'),60);
  assert.equal(rateLimitBudget('login'),10);
  assert.equal(rateLimitBudget('unknown'),5);
});
