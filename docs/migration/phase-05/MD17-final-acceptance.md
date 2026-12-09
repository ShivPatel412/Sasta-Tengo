# MD-17 — Automation Center Final Acceptance Report

- **Task IDs**: `MD-17-01` .. `MD-17-15`
- **Status**: **PASS**
- **Branch**: `feature/phase5-md16-md17-final`
- **Base Commit**: `971d3e8`

## 1. Implemented Functionality

1. **Separated Dashboard Executions vs n8n Collector Inventory (`lib/md17-automation.mjs`, `app/api/admin/automation-center/[[...path]]/route.js`)**:
   - Reuses Phase 4 `next_automation_executions`, `workflowHealth`, `retryDecision`, `retryExecution`, `beginExecution`, and `recordExecution` (`lib/automation-executions.mjs`) alongside read-only `next_control_snapshot` (`n8n.workflows`).
   - Explicitly separates **Tracked Dashboard Executions** (`total`, `succeeded`, `failed`, `running`, `queued`, `uncertain`, `cancelled`, `success_rate_percent`, `avg_duration_ms`) from **n8n Collector Snapshot Workflows** (`production_dispatch_enabled: false`).
   - Redacts webhook credentials/tokens across workflow names, execution details, and correlation summaries.
2. **History, Filtering, Analytics & Retry Safeguards (`MD-17-04` .. `MD-17-14`)**:
   - Bounded pagination (`1..50`) with search, `workflow_id`, `integration`, `status`, and `date_from`/`date_to` filters.
   - `triggerSafeRetry()` delegates strictly to Phase 4 `retryExecution()` with circuit breakers, exponential backoff delay, `manual_review_required`, and `execution_started: false` (no production webhook dispatch).
   - `syncAutomationAlerts()` records deduplicated failure/stale notifications (`AUTOMATION_ALERT`) into `next_system_notifications`.
   - `next_automation_metadata` (`scripts/040-md17-automation-center.sql`) adds dashboard-only categories, tags, schedule labels, and validated cross-links (`project_workspace_id`, `crm_lead_id`, `task_id`, `gaming_job_id`) without altering production n8n workflows.
   - `next_automation_audit` & `triggerSyntheticManualRun()` permit controlled synthetic runs (`synth-*` or `allow_synthetic_test = 1`) with confirmation and idempotency deduplication, blocking any production workflow execution (`403`).
3. **Frontend Workspace (`/dashboard/automations`, `app/dashboard/[[...path]]/automation-workspace.jsx`)**.

## 2. Verification Summary

- **Unit & Regression Tests**: `npm test` passed (`497 PASS, 0 FAIL`, including `tests/md17-automation.test.mjs`).
- **Next.js Build**: `npm run build` compiled cleanly.
- **Isolated API, Collector & Browser Verification**: Verified 401/403/503 gates, retry queuing without dispatch, idempotent synthetic workflow execution (`duplicate: false` -> `duplicate: true`), blocked production trigger (`403`), alert sync, metadata saving, and Chromium UI (`phase5-final-acceptance.mjs` & `phase5-final-browser.cjs`).

## 3. Known Limitations & Safety Disclosures

- **Fresh backup restoration remains unverified.**
- Production n8n workflow execution remains disabled (`production_dispatch_enabled: false`); only synthetic test execution is active.
