# AUD-G Performance

Isolated Forms test with 1,000 synthetic contacts used 60 HTTP samples and
six concurrent requests. p50 19.29 ms, p95 34.07 ms, p99 43 ms. The first and
tenth pages had 100 records each and distinct source/ID pairs. A single-table
recent-contact EXPLAIN selected contacts_created and estimated 100 rows with
a backward covering index scan. This plan is for the single-table probe,
not the full inbox UNION. No production latency extrapolation.

Development image 1,157,367,418 bytes. Static build directory 2,700,399 bytes
on disk, not browser transfer size. Idle sample application RSS reported by
Docker ~78 MiB and 0% CPU. MySQL approached its 1 GiB test limit, so database
memory headroom needs a production-sized rehearsal. Startup probes succeeded
at first check or after about one second, excluding container/image creation.
Browser layout verification completed, while browser render timing, sustained
CPU/memory under load and real network polling budgets remain open.
