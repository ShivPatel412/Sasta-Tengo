import { admin, rateLimit, sameOrigin } from '../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../lib/db.mjs';
import { jobFromLink } from '../../../../lib/job-hunter-link.mjs';
import {prepareJob} from '../../../../lib/job-hunter-actions.mjs';
import {
  getDashboardJobs,
  getDashboardJobDetails,
  getDashboardStats,
  updateJobStatus,
  updateJobDraft,
  getDashboardTasks,
  queueJobTask,
  storeDiscoveredJobs
} from '../../../../lib/job-hunter.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

export async function GET(request) {
  return handle(async () => {
    await admin();
    const url = new URL(request.url);
    const view = url.searchParams.get('view') || '';
    const jobId = url.searchParams.get('job_id') || '';

    if (view === 'stats') {
      const stats = await getDashboardStats();
      return Response.json(stats, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (view === 'tasks') {
      const tasks = await getDashboardTasks();
      return Response.json(tasks, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (jobId) {
      const details = await getDashboardJobDetails(jobId);
      return Response.json(details, { headers: { 'Cache-Control': 'no-store' } });
    }

    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20));
    const search = url.searchParams.get('search') || '';
    const location = url.searchParams.get('location') || '';
    const role = url.searchParams.get('role') || '';
    const source = url.searchParams.get('source') || '';
    const group = url.searchParams.get('group') || '';
    const status = url.searchParams.get('status') || '';
    const score_min = url.searchParams.get('score_min') ? Number(url.searchParams.get('score_min')) : undefined;
    const score_max = url.searchParams.get('score_max') ? Number(url.searchParams.get('score_max')) : undefined;

    const data = await getDashboardJobs({ page, limit, search, location, role, source, status, group, score_min, score_max });
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
  });
}

export async function PATCH(request) {
  return handle(async () => {
    await admin(); sameOrigin(request); assertWritable();
    const data = await body(request, 64000);
    const { action, job_id, draft_id, status, content, applied_at } = data;

    if (action === 'update_status') {
      if (!job_id || !status) throw new HttpError(422, 'job_id and status are required.');
      return Response.json(await updateJobStatus(job_id, status));
    }

    if (action === 'mark_applied') {
      if (!job_id) throw new HttpError(422, 'job_id is required.');
      return Response.json(await updateJobStatus(job_id, 'applied', { applied_at: applied_at || new Date().toISOString() }));
    }

    if (action === 'update_draft') {
      if (!draft_id || !content) throw new HttpError(422, 'draft_id and content are required.');
      return Response.json(await updateJobDraft(draft_id, content));
    }

    throw new HttpError(422, 'Invalid patch action.');
  });
}

export async function POST(request) {
  return handle(async () => {
    const owner = await admin(); sameOrigin(request); assertWritable();
    const data = await body(request, 80000);
    const { action, job_id, skill, message, reason } = data;

    if (action === 'import_link') {
      await rateLimit(request, 'job-hunter-link-import', String(owner.id));
      const job = await jobFromLink(data);
      if (!job) return Response.json({needs_details: true});
      const result = await storeDiscoveredJobs([job], {includeExisting: true});
      const id = result.inserted_jobs[0]?.id || result.existing_id;
      if (!id) throw new HttpError(503, 'Job Hunter could not confirm the saved job.');
      if (!result.inserted) return Response.json({job_id: id, message: 'This job is already in your list.'});
      let message = 'Job added and match analysis saved.';
      try { await prepareJob({job_id:id,skill:'score'}); }
      catch { message = 'Job added. Match analysis could not be confirmed. Refresh the job or use Analyze match.'; }
      return Response.json({job_id: id, message});
    }

    if(action==='analyze_job' || action==='generate_draft') {
      return Response.json(await prepareJob({job_id,skill:action==='analyze_job'?'score':skill}),{headers:{'Cache-Control':'no-store'}});
    }

    if (action === 'agent_task') {
      const taskSkill = skill || 'help';
      const taskMsg = message || 'Agent request';
      const taskReason = reason || 'Dashboard manual trigger';

      if (!process.env.SHIV_JOB_API_TOKEN || process.env.SHIV_JOB_API_TOKEN.length < 32) throw new HttpError(503, 'Job Hunter task integration is not configured.');
      // Reuse the existing validated durable task-ingestion path.
      const syntheticReq = new Request('https://internal/api/job-hunter/agent-tasks', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${process.env.SHIV_JOB_API_TOKEN}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          message: taskMsg,
          job_id: job_id || null,
          skill: taskSkill,
          reason: taskReason,
          requires_approval: true,
          status: 'queued'
        })
      });

      // Persist the approved task request only. No workflow execution is confirmed here.
      const queued = await queueJobTask(syntheticReq);
      if (!queued.ok) return queued;
      return Response.json({ ...await queued.json(), execution_started: false, message: taskSkill==='help'?'Note saved for review':'Request saved for review' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    throw new HttpError(422, 'Invalid post action.');
  });
}
