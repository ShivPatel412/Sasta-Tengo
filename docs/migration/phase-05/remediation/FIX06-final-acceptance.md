# FIX-06 Remediation acceptance

Candidate Git revision `1a7d4232bbcbf623f644b57ab67d61213e29711f`. Docker image ID `sha256:b50d7127ca55f3e6a712e1bb1888843efea02cfe394caac91dc6f4bcab63095b`. Image rebuilt from a Git archive using the Dockerfile and cached dependencies. Its revision label matched Git. Both isolated write and read-only instances returned HTTP 200 on readiness. The later documentation checkpoint records this exact runtime candidate.

| Check | Result |
| --- | --- |
| Full regression | 510 passed, 0 failed. Includes nine deterministic streaming tests. |
| Integrated API and upgrade | 50 assertions passed. Synthetic fresh and legacy-upgrade MySQL 8.4 schemas both had 93 tables. Compared table names, column definitions and index definitions showed no differences. |
| Private route probes | 131 requests across 60 admin files. 128 denied with 401 and three gated with 404. All no-store. See FIX-02 for remaining coverage. |
| Browser layout | 238/238 combinations across 17 modules, seven viewports and two themes. No flagged overflow, page exceptions or unexpected server errors under this harness. |
| Streaming over built image | Both authenticated routes returned distinct deltas and completion with provider usage and persisted prompt evaluation. Six auth, origin and read-only negatives passed. |
| Interactive streaming | Model Lab displayed partial output, completed and preserved partial text on cancellation. Prompt Library displayed partial output, then the rendered input and completed output. No page exceptions. |
| Forms timing | 1,000 synthetic contacts, 60 HTTP timings at six concurrent requests. First and tenth pages each returned 100 rows. p50 13.70 ms, p95 38.34 ms, p99 44.07 ms. Prior audit measured 19.29, 34.07 and 43 ms respectively. This is one staged sample and tails were slightly higher. |

Evidence is in [staging HTTP results](evidence/integrated-http.json), [browser matrix](evidence/browser-layout-matrix.json) [Forms timing](evidence/forms-latency.json), [interactive output](evidence/interactive-streaming.txt), [Model Lab screenshot](evidence/model-lab-stream.png) and [Prompt Library screenshot](evidence/prompt-library-stream.png). Docker used private temporary networks, isolated MySQL with synthetic sessions and least-privilege app credentials, and disabled outbound delivery and automation dispatch. The named remediation containers and networks were cleaned up.

Production remained healthy and its local website returned HTTP 200. The same container image and start timestamp were observed before and after. Production reported `MIGRATION_READ_ONLY=0` at initial and final inspection. That existing value was left as found under the no-production-changes scope. No push, deployment or production write was performed.
