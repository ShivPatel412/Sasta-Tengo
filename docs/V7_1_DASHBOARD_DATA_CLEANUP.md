# V7.1 dashboard data cleanup

Applied a reversible visibility filter. Only V7.1-tagged requests and a V7.1 worker projection with matching request and source IDs enter the Gaming Studio view. Retained data can still support receipts, duplicate prevention, schedules and recovery. Zero production records were deleted.

| Table | Read-only count | Treatment |
| --- | ---: | --- |
| Funny Reel Jobs | 7 | Excluded from the new view |
| Funny Reel Events | 329 | Excluded |
| Social Weekly Queue | 16 | Preserved. All 16 observed rows were Gaming, 11 published and 5 queued. |
| Gaming Approvals | 0 | Excluded |
| Social QA Exports | 4 | Preserved. Shared dependencies. |
| Gaming Feedback | 29 | Preserved |
| Instagram Reel Publishes | 14 | Preserved |
| YouTube Shorts Uploads | 14 | Preserved |
| V7 Instagram Receipts | 0 | Preserved |
| V7 YouTube Receipts | 0 | Preserved |

The absence of Tech rows in this snapshot does not establish Tech publication health. TECH-01 through TECH-04 remain active. TECH-03 recorded successful executions 155640, 155641, and 155642 on 2 December 2026. Those execution statuses do not confirm any particular upload. Reconciliation of stuck Tech uploads remains unverified. No Tech workflow or record was changed.

Physical cleanup remains on hold pending row-level dependency and duplicate-prevention reconciliation. This rollout requires no delete manifest or rollback export because it performs no deletion. Rollback restores the former view from Git while preserving both sets of records.
