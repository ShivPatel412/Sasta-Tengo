# MD-13 — Business Hub Final Acceptance Report

- **Task IDs**: `MD-13-01` .. `MD-13-13`
- **Status**: **PASS**
- **Branch**: `feature/phase5-md13-md14`
- **Base Commit**: `3a30511`

## 1. Implemented Functionality

1. **Additive Database Storage (`scripts/037-md13-business-hub.sql`)**:
   - `next_businesses`: owner-scoped business profiles (`name`, `description`, `industry`, `lifecycle`, validated `website_url`, `goals_summary`, `startup_plan` JSON, `internal_notes`, optimistic `version`).
   - `next_business_offerings`: product & service catalog with currency-tagged pricing estimates and development lifecycle.
   - `next_business_ledger`: recorded actual revenue (`paid`, `pending`, `invoiced`, `refunded`) and expenses (including recurring flags), stored with exact `DECIMAL(15,2)` amounts and ISO 4217 currencies.
   - `next_business_goals` & `next_business_links`: operational/revenue/customer/milestone targets and relational links to real `crm_lead`, `contact`, `project_workspace`, `task`, and `idea` records.
2. **Financial Integrity & CSV Reporting (`lib/md13-business.mjs`, `/api/admin/business/[[...path]]`)**:
   - `computeFinancialSummary()` aggregates ledger entries in BigInt integer cents (`100n` minor units) per ISO currency to prevent floating-point drift.
   - Strictly separates **Collected Revenue** (`paid` revenue) from **Pending/Invoiced Revenue** and **Unverified CRM Pipeline Estimates** (`pipeline_estimates_excluded_from_revenue: true`).
   - Period filters (`date_from`, `date_to`), business lifecycle filters, and validated CSV export reusing `buildCsv` (`lib/crm-csv.mjs`) with CWE-1236 spreadsheet formula neutralization.
3. **Frontend Workspace (`/dashboard/business`, `app/dashboard/[[...path]]/business-workspace.jsx`)**:
   - Metrics overview, multi-currency financial dashboard cards, CSV download button, business editor, ledger entry manager, offerings catalog, goals, CRM/project/task/idea link manager, and startup plan editor.

## 2. Verification Summary

- **Regression Tests**: `npm test` passed (`492 PASS, 0 FAIL`, including `tests/md13-business.test.mjs`).
- **Next.js Build**: `npm run build` succeeded (`0` errors).
- **Isolated MySQL 8.4 + API + Chromium Verification**: Verified multi-currency ledger arithmetic (`INR` collected `120000.50`, expenses `35000.25`, net actual `85000.25`, pipeline estimate separate `500000.00`, `USD` `1500.00`), CRM/Project/Task/Idea links, CSV formula injection protection, and Desktop/Tablet/Mobile Light & Dark responsiveness (`0` page errors, `0` unexpected 5xx, `xssTriggered: false`).

## 3. Known Limitations & Safety Disclosures

- **Fresh backup restoration remains unverified.** Do not claim otherwise.
- Full host monitoring remains deferred to `MD-16`.
- No changes were pushed or applied to production systems.
