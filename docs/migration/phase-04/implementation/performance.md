# BE-08 — Implemented source improvements; Pending independent verification
- Pushed the seven-day activity predicate into each contacts/appointments UNION arm so older rows can be filtered before materialization. Existing dashboard fields preserved.
- Automation history runs its independent count and bounded page query concurrently; migration 016 prepares history/status/workflow indexes.
- Identified existing Job Hunter stats downloading whole datasets and counting a provider-limited result. Prepared a single aggregate RPC (018-job-hunter-stats-supabase.sql) in the EXISTING Job Hunter Supabase store. JOB_HUNTER_STATS_RPC=1 opts into it only after separately approved application. Default keeps legacy callers/provider shape.
- Preferences suppressions no longer increment SMTP delivered counts; appointment/project request labels use stored request_data.
- Existing finite MySQL pool/queue, bounded media decoder, single-flight thumbnail processing and indexed media usage helpers are reused without changes to completed BE-05.
No speculative caches, extra workers, dependencies or database instances. No benchmark/profiling/load execution. The RPC/schema/permissions require independent review; legacy stats remain provider-limited until enabled.
