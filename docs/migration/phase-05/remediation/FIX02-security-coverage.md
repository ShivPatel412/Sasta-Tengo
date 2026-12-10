# FIX-02 Route-level security coverage

All 80 route files were inventoried. Each of the 60 admin files received an anonymous HTTP check for every detected explicit verb at one representative URL. Of 131 requests, 128 returned 401 and the three local-only endpoints returned 404. Every response used no-store. A 404 documents the release image's local-only feature gate. The chosen URL does not exercise every action within a catch-all.

Static markers record guard references somewhere in that file. Shared handlers, branches, implicit methods, token gates and owner predicates need independent review. Entries outside the admin surface are inventory only in this pass.

Project worker dispatch now asserts migration read-only after local/operator authentication and before parsing or dispatch. The production-mode image blocks this development-only route. A dispatch-level integration check in a dedicated local-master fixture remains open. GitHub import and the CRM notification POST act as read/preview operations.

Integrated tests cover sampled same-origin, read-only, rate, scoped owner data, private access, input validation and sanitized replies. New streaming routes passed anonymous, wrong-origin and read-only checks. The existing AI private origin and redirect protections and PDF decompression budget remain covered by regression tests. Full per-action authorization and owner isolation, request-size and resource limits, XSS handling, SSRF, traversal, upload checks, SQL parameterization, private media, session revocation, error/secret handling and concurrency remain acceptance gaps for the untested methods and branches.

| Route file pattern | Explicit HTTP methods | Static references | Anonymous representative probe |
| --- | --- | --- | --- |
| `/api/admin/[...path]` | GET, POST, PUT, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, DELETE 401 |
| `/api/admin/automation-center/[[...path]]` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/automation-executions` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/backend-health` | GET, POST | admin, origin, readOnly, rate | GET 401, POST 401 |
| `/api/admin/business/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/control-room` | GET | admin | GET 401 |
| `/api/admin/crm-analytics` | GET | admin, rate | GET 401 |
| `/api/admin/crm-appointments/[[...path]]` | GET, POST, PUT, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401 |
| `/api/admin/crm-csv/[[...path]]` | GET, POST | admin, origin, readOnly, rate | GET 401, POST 401 |
| `/api/admin/crm-notes/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/crm-notifications` | GET, POST | admin, origin, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/crm-reminders/[[...path]]` | GET, POST, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PATCH 401 |
| `/api/admin/crm-search` | GET | admin, rate | GET 401 |
| `/api/admin/crm-whatsapp` | GET, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, PATCH 401 |
| `/api/admin/crm/[[...path]]` | GET, POST, PUT, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401 |
| `/api/admin/experience-workspace/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/forms` | GET | admin | GET 401 |
| `/api/admin/funny-reels` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/gaming-calibration/[dataset]/[asset]` | GET, HEAD | admin | GET 401, HEAD 401 |
| `/api/admin/gaming-calibration` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/gaming-private-reels/[job]/[asset]/[kind]` | GET, HEAD | admin | GET 401, HEAD 401 |
| `/api/admin/gaming-status` | GET | admin | GET 401 |
| `/api/admin/gaming-studio-v2/[[...path]]` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/gaming-v7-dashboard` | GET | admin, rate | GET 401 |
| `/api/admin/gaming-v7/framing/assets/[assetId]` | GET | admin | GET 401 |
| `/api/admin/gaming-v7/framing` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/github-import` | POST | admin, origin, rate, boundedBody | POST 401 |
| `/api/admin/ideas/[[...path]]` | GET, POST, PUT, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, DELETE 401 |
| `/api/admin/jobs-v2/[[...path]]` | GET, POST, PUT, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401 |
| `/api/admin/jobs` | GET, POST, PATCH | admin, origin, readOnly, boundedBody | GET 401, POST 401, PATCH 401 |
| `/api/admin/knowledge/[[...path]]` | GET, POST, PUT, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, DELETE 401 |
| `/api/admin/lead-conversations` | GET, PATCH | admin, origin, readOnly, boundedBody | GET 401, PATCH 401 |
| `/api/admin/master-activity` | GET | admin, rate | GET 401 |
| `/api/admin/master-automation` | GET | admin, rate | GET 401 |
| `/api/admin/master-kpis` | GET | admin, rate | GET 401 |
| `/api/admin/master-notifications` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/master-project-overview` | GET | admin, rate | GET 401 |
| `/api/admin/master-search` | GET | admin, rate | GET 401 |
| `/api/admin/master-settings/[[...path]]` | GET, PUT, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, PUT 401, DELETE 401 |
| `/api/admin/media-library/[file]` | GET | admin | GET 401 |
| `/api/admin/media-library` | GET | admin | GET 401 |
| `/api/admin/media-library/summary` | GET | admin | GET 401 |
| `/api/admin/media-library/thumbnail/[file]` | GET | admin, readOnly | GET 401 |
| `/api/admin/models/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/notifications` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/project-drafts/[[...path]]` | GET, POST | admin, origin, readOnly | GET 401, POST 401 |
| `/api/admin/project-media/[file]` | GET | admin, localOnly | GET 404 |
| `/api/admin/project-worker` | GET, POST | admin, origin, readOnly, rate, boundedBody, localOnly | GET 404, POST 404 |
| `/api/admin/project-workspace/[[...path]]` | GET, POST, PUT, PATCH, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401, DELETE 401 |
| `/api/admin/prompts/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/roadmap/[[...path]]` | GET, POST, PUT | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401 |
| `/api/admin/sales-leads/[[...path]]` | GET, POST, PUT, PATCH | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401 |
| `/api/admin/server/[[...path]]` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/tasks-v2/[[...path]]` | GET, POST, PUT, PATCH, DELETE | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401, PUT 401, PATCH 401, DELETE 401 |
| `/api/admin/tasks/[[...path]]` | GET, POST, PUT, PATCH | admin, origin, readOnly, boundedBody | GET 401, POST 401, PUT 401, PATCH 401 |
| `/api/admin/upload` | POST | admin, origin, readOnly | POST 401 |
| `/api/admin/whatsapp-leads` | GET, PATCH | admin, origin, readOnly, boundedBody | GET 401, PATCH 401 |
| `/api/admin/workflows/[[...path]]` | GET, POST | admin, origin, readOnly, rate, boundedBody | GET 401, POST 401 |
| `/api/admin/workspace-settings` | GET | admin | GET 401 |
| `/api/admin/youtube` | GET, PATCH | admin, origin, readOnly, boundedBody | GET 401, PATCH 401 |
| `/api/control-room/framing-approvals` | GET | See handler | Not run in this matrix |
| `/api/control-room/snapshot` | POST | boundedBody | Not run in this matrix |
| `/api/job-hunter/agent-tasks` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/application-drafts` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/follow-ups` | GET | See handler | Not run in this matrix |
| `/api/job-hunter/ingest` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/interview-packs` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/recovery` | GET | See handler | Not run in this matrix |
| `/api/job-hunter/reminders` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/resume-drafts` | POST | See handler | Not run in this matrix |
| `/api/job-hunter/score` | POST | See handler | Not run in this matrix |
| `/api/jobs/automation-events` | POST | readOnly, boundedBody | Not run in this matrix |
| `/api/jobs/leads/[[...path]]` | GET, POST, PATCH | readOnly, boundedBody | Not run in this matrix |
| `/api/jobs/notifications` | GET | readOnly | Not run in this matrix |
| `/api/jobs/projects` | GET, POST | readOnly | Not run in this matrix |
| `/api/jobs/whatsapp-leads` | GET, POST | readOnly, boundedBody | Not run in this matrix |
| `/api/media/[category]/[filename]` | GET | See handler | Not run in this matrix |
| `/api/overview` | See handler | See handler | Not run in this matrix |
| `/api/submit-rsvp` | POST | See handler | Not run in this matrix |
| `/api/v1/[...path]` | GET, POST | See handler | Not run in this matrix |
