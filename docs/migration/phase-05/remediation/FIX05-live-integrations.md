# FIX-05 Live integration evidence

| Integration | Evidence | Result |
| --- | --- | --- |
| Gaming V7 | Default host collector file dated 4 December 2026 projected one valid V7 job, one quality status, zero approved candidates and no reported live publication buckets. Projection classified the feed stale and public release disabled. Production application database counted zero V7 source requests and lacked the newer Gaming source/review tables. | Partial. Fresh job/candidate details, HOLD reasons, QA and publication receipts, protected preview playback, signed media access and live worker telemetry remain unverified. |
| Server Control | Existing production app reported no control snapshot row and no configured file override. Historical host file included 12 service rows and one recognized WSL storage field. Direct WSL GPU metrics were available separately. Isolated acceptance exercised stale and scoped collector behavior and edge redaction with synthetic data. | Partial. Fresh Windows, WSL, container, GPU and filesystem projection in the app remains open. |
| Automation Center | Read-only personal-project n8n connector reported 236 workflows, of which 200 were retrieved in the expanded sample and 19 were active in that sample. Three targeted workflow history reads returned 12 execution records, all with success status. | Partial. Connector access and sampled production metadata passed. Full inventory and current app/collector parity remain open. Dispatch stays disabled. |

Read-only metadata access used existing sources. No production workflow was run, no worker job or message was dispatched, no preview URL or token was disclosed, and nothing was rendered or published.
