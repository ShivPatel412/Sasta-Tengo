import {
  admin,
  sameOrigin,
  rateLimit
} from '../../../../../lib/auth.mjs';

import {
  assertWritable,
  body,
  handle,
  HttpError
} from '../../../../../lib/db.mjs';

import {
  listSalesLeads,
  listKanbanLeads,
  getSalesLead,
  createSalesLead,
  updateSalesLead,
  convertSalesLead,
  moveSalesLead,
  salesPipelineStats,
  getSalesLeadSources,
  getSalesLeadActivity,
  searchSalesContacts,
  searchConvertibleSubmissions
} from '../../../../../lib/crm-sales-leads.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value,status=200) =>
  Response.json(value,{
    status,
    headers:{
      'Cache-Control':'private, no-store'
    }
  });

export async function GET(request,context) {
  return handle(async()=>{

    const owner = await admin();

    await rateLimit(
      request,
      'crm-sales-read',
      String(owner.id)
    );

    const {path=[]} = await context.params;

    if (path.length === 0) {
      return json(
        await listSalesLeads(
          new URL(request.url)
        )
      );
    }

    if (
      path.length === 1 &&
      path[0] === 'board'
    ) {
      return json(
        await listKanbanLeads(new URL(request.url))
      );
    }

    if (
      path.length === 1 &&
      path[0] === 'stats'
    ) {
      return json(
        await salesPipelineStats()
      );
    }

    if (
      path.length === 1 &&
      path[0] === 'contacts'
    ) {
      return json(
        await searchSalesContacts(new URL(request.url))
      );
    }

    if (
      path.length === 1 &&
      path[0] === 'submissions'
    ) {
      return json(
        await searchConvertibleSubmissions(new URL(request.url))
      );
    }

    if (path.length === 1) {
      return json(
        await getSalesLead(path[0])
      );
    }

    if (
      path.length === 2 &&
      path[1] === 'activity'
    ) {
      await getSalesLead(path[0]);

      return json(
        await getSalesLeadActivity(path[0])
      );
    }

    if (
      path.length === 2 &&
      path[1] === 'sources'
    ) {
      await getSalesLead(path[0]);

      return json(
        await getSalesLeadSources(path[0])
      );
    }

    throw new HttpError(404,'Not found.');
  });
}

export async function POST(request,context) {
  return handle(async()=>{

    const owner = await admin();

    sameOrigin(request);
    assertWritable();

    await rateLimit(
      request,
      'crm-sales-write',
      String(owner.id)
    );

    const {path=[]} = await context.params;

    if (path.length === 0) {
      return json(
        await createSalesLead(
          await body(request,4096),
          owner
        ),
        201
      );
    }

    if (
      path.length === 1 &&
      path[0] === 'convert'
    ) {
      return json(
        await convertSalesLead(
          await body(request,4096),
          owner
        ),
        201
      );
    }

    throw new HttpError(404,'Not found.');
  });
}

export async function PUT(request,context) {
  return handle(async()=>{

    const owner = await admin();

    sameOrigin(request);
    assertWritable();

    await rateLimit(
      request,
      'crm-sales-write',
      String(owner.id)
    );

    const {path=[]} = await context.params;

    if (path.length !== 1) {
      throw new HttpError(404,'Not found.');
    }

    return json(
      await updateSalesLead(
        path[0],
        await body(request,4096),
        owner
      )
    );
  });
}

export async function PATCH(request,context) {
  return handle(async()=>{

    const owner = await admin();

    sameOrigin(request);
    assertWritable();

    await rateLimit(
      request,
      'crm-sales-stage',
      String(owner.id)
    );

    const {path=[]} = await context.params;

    if (
      path.length !== 2 ||
      path[1] !== 'stage'
    ) {
      throw new HttpError(404,'Not found.');
    }

    return json(
      await moveSalesLead(
        path[0],
        await body(request,1024),
        owner
      )
    );
  });
}
