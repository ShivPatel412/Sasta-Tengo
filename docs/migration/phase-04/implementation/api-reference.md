# Phase 4 backend API reference — Pending independent verification
All admin routes use existing administrator sessions. Mutations require exact APP_ORIGIN, same-origin protections, write gate and bounded JSON/rate limiting where implemented. Responses are no-store. Do not call these routes against production for this task.

| Route | Method | Contract / auth |
|---|---|---|
| /api/admin/automation-executions | GET | Admin; page/limit, workflow_id/integration/status; view=health groups success/failure/stale counts |
| /api/admin/automation-executions | POST | Admin; {action:"retry",id}; intent only, no dispatch |
| /api/jobs/automation-events | POST | AUTOMATION_CALLBACK_KEY bearer; begin or optimistic-version event below |
| /api/jobs/projects?action=discover | GET | Existing PROJECT_AUTOMATION_KEY bearer; bounded owner-only page |
| /api/jobs/projects | GET/POST | Existing listing/inspect/upload/draft contracts retained; manual publication config |
| /api/admin/gaming-status | GET | Admin read-only aggregate, worker/resource receipts, private preview paths |
| /api/admin/funny-reels | GET/POST | Existing V7.1 intake/controller; not invoked in this task |
| /api/admin/gaming-v7/framing | GET/POST | Existing candidate quality_score/confidence, previews and manual revision-aware decisions |
| /api/admin/jobs | GET/PATCH/POST | Existing Supabase-backed discovery/preparation/tracking/draft actions |
| /api/admin/notifications | GET | Admin; page, view=preferences; IDs/status metadata only |
| /api/admin/notifications | POST | preview (always dry-run), preferences, retry with delivery_reviewed:true |
| /api/admin/backend-health | GET | Admin current state, ?view=history; unhealthy current state HTTP 503 |
| /api/admin/backend-health | POST | Admin capture only; no background service activated |

## Automation callbacks
Begin: {action:"begin",workflow_id,workflow_name,integration,operation,idempotency_key,correlation_id?}.
integration: github/n8n/gaming/job_hunter. operation: discover/inspect/prepare/score/render/publish/email/submit/workflow.
Capture returned numeric version and string id. Event: {id,version,status,execution_id?,error_code?}; status running/succeeded/failed/uncertain/cancelled. Each applied event increments version. A stale event, completed execution or delayed retry before available_at returns 409.
error_code is a fixed category (TIMEOUT,CONNECTION,CONFIGURATION,UPSTREAM_REJECTED,RATE_LIMIT,CONFLICT,UNKNOWN). Never include provider error text/credentials/bodies. accepted acknowledgement is not completion.
The dedicated callback key can report metadata for integrations; it cannot approve a project, start a worker, send email or submit an application.

## Configuration names
Reuse protected existing values: DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD/DB_SSL, ADMIN_EMAIL, RATE_LIMIT_SECRET, APP_ORIGIN, MASTER_DASHBOARD_ENABLED, MEDIA_STORAGE_ROOT, CONTROL_ROOM_PUSH_KEY, CONTROL_ROOM_SNAPSHOT_PATH, TRUSTED_PROXY_REQUIRED/TRUSTED_PROXY_SECRET.
New/remaining: PROJECT_AUTOMATION_KEY, PROJECT_GITHUB_OWNER, PROJECT_AUTOMATION_AUTO_PUBLISH=0, AUTOMATION_CALLBACK_KEY, AUTOMATION_TRACKING_ENABLED=0, JOB_HUNTER_STATS_RPC=0.
Existing Job Hunter: SUPABASE_URL, SUPABASE_SECRET_KEY, SHIV_JOB_API_TOKEN. Gaming: STUDIO_N8N_WEBHOOK_KEY. SMTP: MAIL_DELIVERY_ENABLED=0, SMTP_HOST/PORT/SECURE/USER/PASSWORD/FROM, LEAD_RECIPIENT, optional NOTIFICATION_EMAIL, CRON_SECRET.
Operational-only: SASTA_RELEASE_IMAGE, SASTA_RUNTIME_ENV_FILE, SASTA_HOST_PORT, SASTA_FRONTEND_NETWORK, BACKUP_ROOT, BACKUP_KEY_FILE, BACKUP_APPROVED, BACKUP_CONSISTENCY_ACK, RESTORE_PREPARATION_APPROVED.
No credentials are supplied by repository examples. Carry forward existing integration secrets privately; do not rotate/retrieve them as part of implementation.
