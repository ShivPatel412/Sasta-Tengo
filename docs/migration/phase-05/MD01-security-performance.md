# MD-01-14 — Security and performance acceptance
Scope: isolated synthetic application/database only; no production performance assertion.

## Security execution
- 76 API assertions pass: missing/invalid/expired/non-administrator sessions, all 12 supporting private GET routes, no-store, no CORS grant, read-only project/preference/read-state writes, cross-site rejection, unsupported methods, SQL injection probe, owner-scoped tasks/search, actual project approval counts, automation pagination/success rate and secure login cookie.
- Read acknowledgements persist in additive owner-scoped table 020; direct SQL service test checks owner separation and duplicate handling. Separate writable HTTP tests pass. Read-only app rejects acknowledgement writes server-side.
- Read keys are length/grammar bounded and SQL-bound, owner ID comes from the authenticated session. Unknown read storage means unavailable, including an empty feed.
- Stored script-shaped synthetic project title remains inert React text in Chromium. No imported conversation fetching, HTML widgets or arbitrary navigation destinations.
- Static client bundle scan checks known fixture secret values and private-key markers; zero matches. This is not an exhaustive secret detector. No real credentials were retrieved.
- UI text/metrics explicitly distinguish process CPU, OS-reported RAM, media filesystem capacity, unknown Docker status, stale GPU and collector-based n8n reports. Tracked history is not labelled all n8n executions.
- Native dialogs, drawer focus cycling/return, keyboard widget controls, active navigation contrast >=4.5, reduced motion, theme persistence and both command shortcuts exercised in Chromium. Search now defers to an already-open modal instead of stealing its focus.

## Repairs
1. Desktop topbar was hidden by previous foundation CSS: restored.
2. Primitive surfaces forced light theme: now inherit explicit local/system choice.
3. Active navigation had low-contrast dark-theme styling: replaced bright filled selection with a dark selection and restrained indicator; browser measures contrast at every requested width/theme.
4. Five-request generic read quota was unsuitable for dashboard refresh/search: fixed explicit read-only Overview budgets (120/10 min) while preserving login=10 and business writes=5. Notification acknowledgement budget=30. Live isolated test allows 120 reads and rejects request 121 with 429.
5. Empty notification feeds no longer assume read persistence exists.
6. Bell/history duplicate fetches consolidated into one workspace provider. Requests abort when obsolete; health polling is non-overlapping, visible-only, has a 12-second timeout and expires data after two minutes.
7. Added covering recent-project index after isolated EXPLAIN showed full scan/filesort. On the same 1,003 synthetic rows, the accepted covering index changes the plan to backward index scan, Using index, estimated five rows. These are planner estimates, not measured production row reads.

## Performance evidence
See md01/api-runtime.txt for final actual p50/p95/p99: 60 read samples, six concurrent clients, three synthetic projects. Browser results record 14 reload-to-project-panel samples separately. Both are warmed isolated development observations, not capacity or production SLO claims.
Bounded business queries per refresh (excluding auth/rate maintenance): KPIs 4, projects 4, recent activity 7 with per-source LIMIT 12, automation 4, notifications 8 bounded sources + one acknowledgement query (latest 50), health 3 underlying source reads. No full-record enumeration for counts. Existing finite pool/queue reused; no extra pool per widget.
The old recent-project plan and revised plan are retained in md01/query-plan-before.txt and query-plan-after.txt. 1,000 query-plan-only fixture rows were removed from the task-owned database after measurement; the original three synthetic portfolio fixtures remained.
No load test or benchmark was sent to production. No server, queue or worker was started outside the task-owned network.
