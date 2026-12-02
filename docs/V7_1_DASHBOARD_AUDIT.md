# V7.1 dashboard audit

The live Git checkout is `portfolio-site`, remote `ShivPatel412/Sasta-Tengo`, branch `main`. The WSL `~/shiv-master-preview` folder is a preview copy without Git metadata. Vercel project `sasta-tengo` serves the website.

| Surface | Before the change | V7.1 |
| --- | --- | --- |
| Gaming Studio | Legacy monitor, schedule, receipts and standalone V7 views | One owner-scoped intake, execution view, and worker report |
| Session, CSRF, writes | Existing admin session, origin and write guard | Reused |
| Website database | MySQL and `next_v7_source_requests` | Same unique owner/source ledger, V7.1-prefixed states |
| Workflow | Archived Sheet queue `gmxVw9pDzGe7lEUM` and legacy progress | Authenticated branch in retained controller `wHd3TZVO26QOU5I9` |
| Worker | Private source/checkpoint store and P0 master script | New queue adapter over the existing worker |
| Progress | Collector and website snapshot push | Same transport, a dedicated V7.1 projection |
| Assets | Legacy media and earlier framing review | No verified V7.1 reel asset available in acceptance |
| Publishing | Earlier Gaming jobs and receipts | Both publishers inactive. No schedule rewrites. |
| Recovery | Stage journal, source receipts, immutable checkpoints | Exposed safe queued pause/resume/cancel and bounded failed-stage retry |
| Tech | Shared Social Weekly Queue and archived SOCIAL-01 | Read-only check. See data cleanup report. |

The previous Gemini branch and old batch entry points exist as manual branches in the retained controller. The new dashboard webhook has no path to those branches. The other ten named workflows remain inactive. The independent admission and private asset handoff are remaining worker integration gates.
