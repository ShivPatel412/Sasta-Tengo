# ST-12 • Next.js API route acceptance matrix

Historical source reference 37ef8888ea759d927364a4cdbfae9576e97fe392. Vercel is paused. This comparison cannot identify Vercel Project Settings, external serverless rewrites or runtime-only settings.

Tracked route files: 40 historical, 41 Studio. A catch-all route can expose multiple resource contracts.

| Route pattern | Vercel exports | Studio exports | Source | Verification |
|---|---|---|---|---|
| /api/admin/[...path] | DELETE, GET, POST, PUT | DELETE, GET, POST, PUT | Changed | HTTP for sessions, stats, projects/types and appointment/lead subsets |
| /api/admin/control-room | GET | GET | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/crm/[[...path]] | GET, PATCH | GET, PATCH | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/forms | GET | GET | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/admin/funny-reels | GET, POST | GET, POST | Changed | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/gaming-calibration/[dataset]/[asset] | GET, HEAD | GET, HEAD | Unchanged | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/gaming-calibration | GET, POST | GET, POST | Unchanged | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/gaming-private-reels/[job]/[asset]/[kind] | GET, HEAD | GET, HEAD | Unchanged | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/gaming-v7/framing/assets/[assetId] | GET | GET | Unchanged | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/gaming-v7/framing | GET, POST | GET, POST | Unchanged | Source inventory. Historical media/worker end-to-end pending |
| /api/admin/github-import | POST | POST | Unchanged | Mocked GitHub adapter coverage. Authenticated provider call pending |
| /api/admin/jobs | GET, PATCH, POST | GET, PATCH, POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/lead-conversations | GET, PATCH | GET, PATCH | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/project-drafts/[[...path]] | GET, POST | GET, POST | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/admin/project-media/[file] | GET | GET | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/project-worker | GET, POST | GET, POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/tasks/[[...path]] | GET, PATCH, POST, PUT | GET, PATCH, POST, PUT | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/upload | POST | POST | Changed | Isolated HTTP with payload, state or byte assertions |
| /api/admin/whatsapp-leads | GET, PATCH | GET, PATCH | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/admin/workflows/[[...path]] | GET, POST | GET, POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/admin/youtube | GET, PATCH | GET, PATCH | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/control-room/framing-approvals | GET | GET | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/control-room/snapshot | POST | POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/job-hunter/agent-tasks | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/application-drafts | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/follow-ups | GET | GET | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/ingest | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/interview-packs | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/recovery | GET | GET | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/reminders | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/resume-drafts | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/job-hunter/score | POST | POST | Unchanged | Source inventory. Supabase/worker end-to-end pending |
| /api/jobs/leads/[[...path]] | GET, PATCH, POST | GET, PATCH, POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/jobs/notifications | GET | GET | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/jobs/projects | GET, POST | GET, POST | Changed | Isolated HTTP with payload, state or byte assertions |
| /api/jobs/whatsapp-leads | GET, POST | GET, POST | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/media/[category]/[filename] | — | GET | Added | Isolated HTTP with payload, state or byte assertions |
| /api/overview | GET | GET | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/photo-posts/[[...path]] | GET, POST | GET, POST | Unchanged | Source inventory. No Phase 4 HTTP acceptance claim |
| /api/submit-rsvp | POST | POST | Unchanged | Isolated HTTP with payload, state or byte assertions |
| /api/v1/[...path] | GET, POST | GET, POST | Changed | HTTP for project/service reads and all three write types. Experience/education methods inventoried |
