import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import { listTasks, createTask, updateTask } from '../lib/workspace-tasks.mjs';
import {
  getTaskOverview, listTasksV2, getTaskDetail, createTaskV2, updateTaskV2, deleteTaskV2,
  addSubtask, updateSubtask, deleteSubtask, addTaskDependency, removeTaskDependency,
  startTaskTimer, stopTaskTimer, addManualTimeEntry, deleteTimeEntry,
  generateRecurrenceOccurrence, searchLinkTargets, getTaskAnalytics,
  getTaskRemindersSummary, recordTaskReminderNotice, listSavedFilters, saveTaskFilter, deleteSavedFilter
} from '../lib/md03-tasks.mjs';
import {
  getProjectOverview, listProjectWorkspaces, getProjectWorkspaceDetail,
  createProjectWorkspace, updateProjectWorkspace, addPhase, updatePhase, deletePhase,
  addMilestone, updateMilestone, linkWorkspaceTask, unlinkWorkspaceTask
} from '../lib/md04-projects.mjs';
import { ingestDraft, reviewDraft, listDrafts } from '../lib/project-automation.mjs';
import { masterProjectOverview } from '../lib/master-project-overview.mjs';

const RUN_LIVE = process.env.PG06B_TASKS_PROJECTS === '1';

test('PG-06B.06 Tasks & Projects Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const created = {
    ownerId: null,
    typeIds: [],
    projectIds: [],
    draftIds: [],
    taskIds: [],
    wsIds: [],
    filterIds: [],
    noticeCorrIds: []
  };

  const oldRepoOwner = process.env.PROJECT_GITHUB_OWNER;
  process.env.PROJECT_GITHUB_OWNER = 'ShivPatel412';

  try {
    const [owner] = await query(
      "INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id,name,email",
      [`TP Owner ${suffix}`, `tp-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    created.ownerId = owner.id;

    // Seed public category + project
    const catName = `Web-${suffix}`;
    const [pt] = await query(
      "INSERT INTO project_types(name,category,created_at,updated_at) VALUES($1,$2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id",
      [catName, catName]
    );
    created.typeIds.push(pt.id);

    const [proj] = await query(
      `INSERT INTO projects(title,description,technologies,category,is_featured,"order",github_url,created_at,updated_at)
       VALUES($1,$2,$3::jsonb,$4,true,1,$5,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`,
      [`Pub Proj ${suffix}`, 'Public desc', JSON.stringify(['Postgres']), catName, `https://github.com/ShivPatel412/pub-${suffix}`]
    );
    created.projectIds.push(proj.id);

    // 1. workspace-tasks legacy + optimistic lock
    const wt = await createTask(owner.id, { title: `WS Task ${suffix}`, project_name: `Proj ${suffix}` });
    created.taskIds.push(wt.id);
    const wtList = await listTasks(owner.id, new URL(`https://example.invalid/?search=${suffix}`));
    assert.equal(wtList.count, 1);
    const wtUpd = await updateTask(owner.id, wt.id, { status: 'review', version: 1 }, true);
    assert.equal(wtUpd.version, 2);
    await assert.rejects(() => updateTask(owner.id, wt.id, { status: 'done', version: 1 }, true), e => e.status === 409);

    // 2. md03-tasks full lifecycle
    const tA = await createTaskV2(owner.id, {
      title: `Task A ${suffix}`,
      category: 'backend',
      tags: ['pg', 'migration'],
      project_id: proj.id,
      status: 'in_progress',
      priority: 'high',
      start_date: '2026-12-01',
      due_date: new Date(Date.now() - 86400 * 1000).toISOString().slice(0, 10),
      estimated_minutes: 90,
      recurrence_rule: { frequency: 'weekly', interval: 1 }
    });
    const tB = await createTaskV2(owner.id, {
      title: `Task B ${suffix}`,
      priority: 'low',
      due_date: new Date(Date.now() + 3 * 86400 * 1000).toISOString().slice(0, 10)
    });
    created.taskIds.push(tA.id, tB.id);

    // Subtasks
    const sub = await addSubtask(owner.id, tA.id, { title: `Subtask ${suffix}` });
    await updateSubtask(owner.id, tA.id, sub.id, { is_completed: true, version: 1 });

    // Dependencies + cycle check
    await addTaskDependency(owner.id, tB.id, { depends_on_task_id: tA.id });
    await assert.rejects(() => addTaskDependency(owner.id, tA.id, { depends_on_task_id: tB.id }), e => e.status === 409);
    // Blocked task B cannot transition to done
    await assert.rejects(() => updateTaskV2(owner.id, tB.id, { status: 'done', version: 1 }, true), e => e.status === 409);

    // Timers (duplicate active blocked 409, stop calculates seconds, manual time)
    const timer = await startTaskTimer(owner.id, tA.id, { notes: 'Focus' });
    await assert.rejects(() => startTaskTimer(owner.id, tB.id, { notes: 'Overlap' }), e => e.status === 409);
    const stopped = await stopTaskTimer(owner.id, tA.id, timer.id);
    assert.ok(stopped.duration_seconds >= 1);
    const manual = await addManualTimeEntry(owner.id, tA.id, { duration_minutes: 15, started_at: '2026-12-09T10:00:00Z', notes: 'Manual' });
    assert.equal(manual.duration_seconds, 900);

    // Recurrence duplicate protection
    const occ1 = await generateRecurrenceOccurrence(owner.id, tA.id);
    assert.equal(occ1.duplicate, false);
    created.taskIds.push(occ1.id);
    const occ2 = await generateRecurrenceOccurrence(owner.id, tA.id, { due_date: occ1.due_date });
    assert.equal(occ2.duplicate, true);
    assert.equal(occ2.id, occ1.id);

    // Overview, List, Detail, Analytics, Saved Filters, Link Targets, Reminders
    const ov = await getTaskOverview(owner.id);
    assert.ok(ov.total >= 4 && ov.overdue >= 1 && ov.blocked >= 1);
    const listed = await listTasksV2(owner.id, new URL(`https://example.invalid/?search=${suffix}&sort=priority_desc`));
    assert.ok(listed.count >= 4);
    assert.equal(listed.data[0].priority, 'high');
    const detail = await getTaskDetail(owner.id, tA.id);
    assert.equal(detail.subtasks.length, 1);
    assert.equal(detail.subtasks[0].is_completed, true);
    assert.ok(detail.time_entries.length >= 2);
    const links = await searchLinkTargets(owner.id, suffix);
    assert.ok(links.projects.some(p => p.id === proj.id));
    const analytics = await getTaskAnalytics(owner.id, 30);
    assert.ok(analytics.time_summary.total_tracked_seconds >= 901);

    const notice1 = await recordTaskReminderNotice(owner.id, tA.id);
    assert.equal(notice1.recorded, true);
    created.noticeCorrIds.push(notice1.correlation_id);
    const notice2 = await recordTaskReminderNotice(owner.id, tA.id);
    assert.equal(notice2.duplicate, true);
    const remSum = await getTaskRemindersSummary(owner.id);
    assert.ok(remSum.overdue.length >= 1);

    const sf = await saveTaskFilter(owner.id, { name: `High ${suffix}`, filters: { priority: 'high' } });
    created.filterIds.push(sf.id);
    assert.equal((await listSavedFilters(owner.id)).length, 1);
    await deleteSavedFilter(owner.id, sf.id);
    created.filterIds.length = 0;

    // 3. md04-projects full lifecycle
    const ws = await createProjectWorkspace(owner.id, {
      project_id: proj.id,
      title: `WS ${suffix}`,
      category: catName,
      lifecycle_state: 'active',
      technologies: ['Next.js', 'PostgreSQL'],
      resource_links: [{ label: 'Repo', url: 'https://github.com/ShivPatel412/sasta' }]
    });
    created.wsIds.push(ws.id);
    // Duplicate public project link rejected 409
    await assert.rejects(() => createProjectWorkspace(owner.id, { project_id: proj.id, title: 'Dup' }), e => e.status === 409);

    const ph = await addPhase(owner.id, ws.id, { title: `Phase 1 ${suffix}`, status: 'in_progress' });
    await updatePhase(owner.id, ws.id, ph.id, { status: 'completed', version: 1 });
    const ms = await addMilestone(owner.id, ws.id, { phase_id: ph.id, title: `MS 1 ${suffix}`, status: 'open', due_date: '2026-12-30' });
    await updateMilestone(owner.id, ws.id, ms.id, { status: 'achieved', version: 1 });
    await linkWorkspaceTask(owner.id, ws.id, { task_id: tB.id, phase_id: ph.id, milestone_id: ms.id });

    const wsList = await listProjectWorkspaces(owner.id, new URL(`https://example.invalid/?search=${suffix}&scope=published`));
    assert.equal(wsList.data.length, 1);
    const wsDetail = await getProjectWorkspaceDetail(owner.id, ws.id);
    assert.equal(wsDetail.phases[0].status, 'completed');
    assert.equal(wsDetail.milestones[0].status, 'achieved');
    assert.ok(wsDetail.tasks.some(t => t.id === tB.id));
    await unlinkWorkspaceTask(owner.id, ws.id, tB.id);
    await deletePhase(owner.id, ws.id, ph.id);
    await updateProjectWorkspace(owner.id, ws.id, { docs_markdown: '# Updated Docs', lifecycle_state: 'testing', version: 1 });

    // 4. project-automation & master-project-overview
    const draft = await ingestDraft({
      repository: `ShivPatel412/auto-${suffix}`,
      revision: 'a'.repeat(64),
      project: {
        title: `Auto Proj ${suffix}`,
        description: 'Automated project description',
        poster: 'https://cdn.example.invalid/cover.png',
        gallery: ['https://cdn.example.invalid/shot1.png'],
        technologies: ['Node.js'],
        github_url: `https://github.com/ShivPatel412/auto-${suffix}`,
        live_url: 'https://cdn.example.invalid/shot1.png',
        category: catName,
        is_featured: false,
        order: 0
      },
      provenance: {
        generated_at: new Date().toISOString(),
        text_model: 'synthetic',
        image_model: 'synthetic',
        screenshot_url: 'https://cdn.example.invalid/shot1.png',
        captured_at: new Date().toISOString(),
        cover_status: 'generated',
        warnings: []
      }
    });
    created.draftIds.push(draft.id);
    assert.equal((await listDrafts()).some(d => d.id === draft.id), true);
    const pubRes = await reviewDraft(draft.id, { action: 'publish', revision: 'a'.repeat(64) }, owner);
    created.projectIds.push(pubRes.project_id);

    const masterOv = await masterProjectOverview(query);
    assert.ok(masterOv.published >= 2);
    assert.ok(masterOv.drafts.published >= 1);

    const md04Ov = await getProjectOverview(owner.id);
    assert.ok(md04Ov.published_portfolio.total >= 2);
    assert.ok(md04Ov.private_workspaces.total >= 1);

    // Cleanup task mutations cleanly through APIs before generic DB cleanup
    await removeTaskDependency(owner.id, tB.id, tA.id);
    await deleteTimeEntry(owner.id, tA.id, manual.id);
    await deleteSubtask(owner.id, tA.id, sub.id);
    await deleteTaskV2(owner.id, occ1.id, 1);
  } finally {
    if (oldRepoOwner === undefined) delete process.env.PROJECT_GITHUB_OWNER;
    else process.env.PROJECT_GITHUB_OWNER = oldRepoOwner;
    try {
      if (created.filterIds.length) await query('DELETE FROM next_task_saved_filters WHERE id = ANY($1)', [created.filterIds]);
      if (created.wsIds.length) {
        await query('DELETE FROM next_project_events WHERE workspace_id = ANY($1)', [created.wsIds]);
        await query('DELETE FROM next_project_milestones WHERE workspace_id = ANY($1)', [created.wsIds]);
        await query('DELETE FROM next_project_phases WHERE workspace_id = ANY($1)', [created.wsIds]);
      }
      if (created.taskIds.length) {
        await query('DELETE FROM next_task_dependencies WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_task_subtasks WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_task_time_entries WHERE owner_id = $1', [created.ownerId]);
        await query('DELETE FROM next_workspace_tasks WHERE owner_id = $1', [created.ownerId]);
      }
      if (created.wsIds.length) await query('DELETE FROM next_project_workspaces WHERE id = ANY($1)', [created.wsIds]);
      if (created.draftIds.length) await query('DELETE FROM project_automation_drafts WHERE id = ANY($1)', [created.draftIds]);
      if (created.projectIds.length) await query('DELETE FROM projects WHERE id = ANY($1)', [created.projectIds]);
      if (created.typeIds.length) await query('DELETE FROM project_types WHERE id = ANY($1)', [created.typeIds]);
      if (created.noticeCorrIds.length) await query('DELETE FROM next_system_notifications WHERE correlation_id = ANY($1)', [created.noticeCorrIds]);
      if (created.ownerId) await query('DELETE FROM users WHERE id = $1', [created.ownerId]);

      for (const table of ['next_workspace_tasks', 'next_task_subtasks', 'next_task_dependencies', 'next_task_time_entries', 'next_task_saved_filters', 'next_project_workspaces', 'next_project_phases', 'next_project_milestones', 'next_project_events', 'project_automation_drafts', 'projects', 'project_types', 'next_system_notifications', 'users']) {
        const [r] = await query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(r.n, 0, `Synthetic cleanup incomplete for ${table}`);
      }
    } finally {
      await closePostgresDatabase();
    }
  }
});
