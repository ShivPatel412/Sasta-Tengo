# V7.1 dashboard integration

The administrator submits a YouTube URL and confirms rights in Gaming Studio. The backend normalizes the source ID, maps it to an owner-scoped UUID and sends an authenticated request to the retained Master Controller. Its new webhook branch validates identifiers, invokes the fixed SSH worker entry point, and returns a durable queue receipt with the original n8n execution ID. The systemd timer dispatches one source job per tick, with a cross-process lock and the worker's existing per-source and GPU locks.

## API and progress

The Job Queue uses the existing persistent intake and duplicate checks. The worker picks up eligible requests in the existing order when capacity is available. The dashboard shows cancellation and other recovery actions only when a job's action list permits them.

Queue priority, reordering, and record deletion require a dedicated backend contract and are deferred until the worker reaches a safe stopping point. Run History uses records returned by the current API, including each run's last reported stage and error. System Logs shows sanitized job snapshots and transitions observed while the dashboard is open. Persisted event history and source titles require new feed fields.

- `GET /api/admin/funny-reels` reads the user's ledger and joins only matching V7.1 job IDs and source IDs to the private status feed.
- `POST /api/admin/funny-reels` accepts `request_id`, `youtube_url`, `rights_confirmed`, or an owner-bound `request_id` and job `action`. A new confirmed job returns 202. Duplicate intake returns 200. A missing receipt keeps the submission eligible for an idempotent retry.
- Worker projection schema `v7-dashboard-feed-v1` carries the current state, stages, verified counts, reason code, update time, and permitted controls. The status push and dashboard polls reuse existing transport. Measurements without worker evidence are unavailable.
- Queued and checkpointed jobs can be paused or cancelled at a boundary. Paused jobs can resume. Retryable failures keep the same job ID and checkpoint files, with a maximum of three dashboard retries. A terminal policy HOLD has no retry button.
- New jobs use local analysis and private defaults. Resuming a registered source preserves its immutable prior policy. Both publishers and distribution are outside this branch.
- Real acceptance reached selection HOLD. Rendering, signed QA, private preview, verified receipts, and per-platform release synchronization remain behind worker gates.

## Retained workflows

| Workflow | ID | In this deployment |
| --- | --- | --- |
| Master Controller | `wHd3TZVO26QOU5I9` | One authenticated intake trigger |
| Source preparation | `OpMl6Ke1fHVsv8kz` | Inactive |
| AI analysis/export | `AWNUZW4Y1xEUKp5m` | Inactive |
| Deferred AV review | `6rrxtzVBrnyuHXeH` | Inactive |
| Candidate selection | `lYIpx99RPUVfmKJD` | Inactive |
| Audio QA | `qgt1kmYSF79w7k6D` | Inactive |
| Layout QA | `zCEjaghoIqOqwwmL` | Inactive |
| Render and QA | `EfWE4VTrhBOE2ZG5` | Inactive |
| Distribution | `vuVP37DpgFqYHBBA` | Inactive |
| Instagram | `zQiHBRJbNFU6lD87` | Inactive |
| YouTube | `ycgnTlj6jSOQTV2A` | Inactive |

Files include the dashboard view and scoped CSS, `app/api/admin/funny-reels/route.js`, `lib/gaming-intake.mjs`, `lib/gaming-v71.mjs`, and the queue, service and collector files under `control-room`. Existing earlier framing API fields and regression fixtures remain on disk for dependency compatibility.
