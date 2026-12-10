# MD-04 Advanced Project Management — Final Acceptance

Date: 2026-12-09.
**PASS — MD-04 ready for separate deployment approval. No push or deployment executed.**

## Executive summary

Completed MD-04 (`MD-04-01` through `MD-04-13`) on branch `feature/phase5-md03-md05`, introducing private development project workspaces separated cleanly from public `projects` portfolio records and reusing the GitHub importer, draft approvals queue, media assets, and MD-03 tasks.

- **Unit & Regression Tests**: **456 PASS / 0 FAIL** (`npm test`, including `tests/md04-projects.test.mjs`).
- **Isolated MySQL 8.4 & HTTP API Acceptance**: **22 PASS / 0 FAIL** (`tests/phase5-md04-acceptance.mjs`) across writable and read-only containers, verifying public `/api/v1/projects` contract isolation, 1:1 linked portfolio constraints, duplicate link conflict (`409`), optimistic concurrency (`409`), phases/milestones/task linking, and tracked time aggregation.
- **Playwright Chromium Acceptance**: **PASS** (`tests/phase5-md04-browser.cjs`) — inert XSS check, workspace detail modal tab traversal (`Workspace & Docs`, `Phases, Milestones & Tasks`, `GitHub, Media & Readiness`, `Analytics & History`), and 0 horizontal overflow across Desktop (`1440x960`), Tablet (`768x900`), and Mobile (`390x844`) in Light and Dark themes (`0` page errors, `0` 5xx responses).
- **Next.js Production Build**: `npm run build` succeeded cleanly.
- **Production Protection**: `diff -u` of `production-before.txt` and `production-after.txt` confirmed zero changes to production containers.

## Implemented scope

| Task ID | Scope | Evidence |
|---|---|---|
| MD-04-01 | System audit | Audited `projects`, `project_types`, `project_automation_drafts`, `lib/public-api.mjs`, `lib/project-automation.mjs`, `lib/github-import.mjs` |
| MD-04-02 | Project overview | `getProjectOverview` showing published vs featured portfolio counts alongside private workspaces, milestones, and GitHub draft queue |
| MD-04-03 | Workspace details | `next_project_workspaces` with goals, category, priority, repository URL, technologies, and internal notes |
| MD-04-04 | Private lifecycle | `planning`, `active`, `testing`, `on_hold`, `completed`, `archived` kept strictly separate from public `projects` publication |
| MD-04-05 | Phases & milestones | Ordered `next_project_phases` and `next_project_milestones` with due dates and acceptance criteria |
| MD-04-06 | Project tasks | Additive `workspace_id`, `phase_id`, `milestone_id` columns linking MD-03 tasks directly into phases and milestones |
| MD-04-07 | Documentation | Plain-text Markdown architecture notes (`docs_markdown`) and safe `https://`/`http://` resource links (`resource_links`) |
| MD-04-08 | GitHub integration | Reuses `project_automation_drafts` metadata (`repository`, `revision`, `status`, `provenance`) without triggering n8n |
| MD-04-09 | Media management | Preserves existing covers and galleries (`cover_preserved` indicator, zero unnecessary cover regeneration) |
| MD-04-10 | Publication management | Manual readiness workflow (`private_draft`, `review_ready`, `approved_manual`, `held`) with `PROJECT_AUTOMATION_AUTO_PUBLISH=0` |
| MD-04-11 | Project analytics | Computed phase progress percentage, milestone counts, task completion, and aggregated tracked dev time |
| MD-04-12 | Project history | Persisted `next_project_events` audit stream across creates, lifecycle transitions, documentation updates, and links |
| MD-04-13 | Acceptance | Complete regression, real DB, HTTP API, Chromium, and build acceptance verified |

## Database migration (additive, isolated test DB only)

- `scripts/028-md04-projects.sql`:
  - Creates `next_project_workspaces`, `next_project_phases`, `next_project_milestones`, `next_project_events`.
  - Adds nullable `workspace_id`, `phase_id`, `milestone_id` and `idx_tasks_workspace` on `next_workspace_tasks`.
- Registered in `lib/database-setup.mjs` and rate limits in `lib/rate-limit.mjs` (`md04-projects-read` = 120, `md04-projects-write` = 60).

## Known limitations

- **Fresh backup restoration**: Remains unverified (carried forward).
- **Full host monitoring**: Remains deferred to MD-16.
- **Automatic publication & n8n triggers**: Kept intentionally disabled pending separate approval.

## Evidence logs

- [API & MySQL Acceptance Output](md04/api-acceptance.txt)
- [Playwright Browser Output](md04/browser-acceptance.txt)
- [Production Before Snapshot](md04/production-before.txt) / [After Snapshot](md04/production-after.txt)
