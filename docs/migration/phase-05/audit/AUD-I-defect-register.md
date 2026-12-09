# AUD-I Defect register

| Priority | Finding | Disposition |
| --- | --- | --- |
| P1 | AI fetches followed redirects and DNS-name runtime allowlists did not pin the destination | Repaired in 3da6e71. Exact configured private-IP origins and no redirect. |
| P1 | Repository image omitted SQL and fresh initialization omitted four migrations | Repaired in 2057013. Fresh runtime initialized, 93-table upgraded/fresh schema compared. |
| P1 | Concurrent disjoint edit pairs could close a task dependency cycle | Repaired in 46f936e. Owner-scoped serialization and real MySQL concurrency regression passed. |
| P1 | PDF decompression capped individual streams and had no aggregate budget | Repaired in 46f936e. Bounded stream count/aggregate output and encrypted unindexed state. |
| P1 | AI streaming incomplete and production restore, actual deployed schema and full route security still lack acceptance | Open. Retain production NO-GO. |
| P2 | Prior responsive script checked 56 combinations without asserting actual theme | Replaced with 238 explicit combinations in e6c64b4. |
| P2 | Acceptance fixtures shared data and the upgrade suite used a fixed database name | Corrected separate fixtures and unique upgrade schema. 3ae6ee9 also accepts a configured model-mock origin. |
| P2 | Gaming collector-dependent acceptance assertions require the documented receipt/dossier inputs | Closed for synthetic acceptance. Seeded authenticated dashboard reads and offline HOLD passed. Live compatibility remains open. |
| P3 | Docker image includes full source and build tools and is larger than needed | Deferred until release packaging work. |
