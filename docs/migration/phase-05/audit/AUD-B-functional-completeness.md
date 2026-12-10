# AUD-B Functional completeness

A PASS in a suite applies to the tested flows. It does not establish every
original requirement. This table records independent scope and missing evidence.

| Module | Classification | Results and limits |
| --- | --- | --- |
| MD-01 Overview | Partially verified | Registry and layout passed, as did authenticated KPI, search and notification reads. This run did not repeat every widget and notification mutation from MD-01. |
| MD-02 CRM | Verified tested scope | 80 HTTP/security checks. Existing staged follow-up and outbound restrictions remain. |
| MD-03 Tasks | Verified tested scope | 44 checks including linked task operations, timers, recurrence and stale writes. Concurrent cycle regression also passed against MySQL. Recurring scheduling intentionally disabled. |
| MD-04 Projects | Verified tested scope | 22 checks including private workspace, phases, milestones and task links. Public records remained separate. Automatic publication disabled. |
| MD-05 Experience | Verified tested scope | 18 checks for private workspace and editorial controls. |
| MD-06 Gaming Studio | Partial | Joint Gaming suite passed 13 checks after adding the missing collector fixture. Verified synthetic intake, duplicate response, HOLD, editorial updates and publication receipt projection. |
| MD-07 Gaming AI V7 | Unavailable integration | Authenticated offline HOLD and disabled dispatch verified. Synthetic checkpoints, candidates and fresh telemetry passed. Live worker compatibility and signed media remain unverified. |
| MD-08 Job Hunter | Partial | Joint MD-08/09 suite passed 25 checks including local job management and deterministic match scoring. Live provider flows unverified. Submission stays manual. |
| MD-09 Settings | Verified tested scope | Joint suite verified persistence, export and session revocation with same-owner sessions. |
| MD-10 Idea Vault | Verified tested scope | Joint MD-10/11 suite passed 70 checks including single conversion to private project workspace and provenance. |
| MD-11 Knowledge Base | Partial | Joint suite verified document workflows and filtering. Full PDF fidelity, OCR, semantic indexing and RAG unavailable or unverified. |
| MD-12 AI Model Lab | Partial | Joint MD-12/15 suite passed 44 checks with a loopback Ollama-shaped mock. Native streaming and real inference/benchmark acceptance open. |
| MD-13 Business Hub | Verified tested scope | Joint MD-13/14 suite passed 45 checks, including synthetic totals and business relationships. Live exchange-rate attribution and financial reconciliation unverified. |
| MD-14 Personal Roadmap | Verified tested scope | Joint suite verified progress and reminder idempotency. External reminders intentionally disabled. |
| MD-15 Prompt Library | Partial | Joint suite tested revisions, templates and references with mock inference. Real model integration unverified. |
| MD-16 Server Control | Partial | Integrated suite exercised synthetic collector scopes, log redaction and operation guards. Live Windows/WSL/GPU collector unverified. |
| MD-17 Automation Center | Partial | Integrated suite tested synthetic execution, duplicate prevention and retry intent. Production workflow dispatch intentionally disabled. |

See the independently executed suite results in [evidence](evidence/).
Earlier report metrics and screenshots are historical evidence. The prior
combined browser test covered 4 modules in its width/theme loop, even though
it navigated all 17. The audit matrix tests 17 modules explicitly.
