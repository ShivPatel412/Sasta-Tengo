# AUD-C Security and privacy

The audit found 60 private route files and exercised one anonymous GET per
approved module, with 401 and no-store for all 17. Module suites exercised
authenticated writes, origin and read-only guards, bound inputs, version
conflicts, private access, session revocation and CSV escaping in tested paths.
This is sampled runtime coverage. Route-by-route negative coverage for all
methods, all owner boundaries and a privileged runtime log/secret audit remain
open. The generic rate limiter uses fixed time buckets.

The AI runtime previously performed default redirects and accepted configured
DNS names. It now rejects redirects and credentials, canonicalizes localhost
to a literal loopback address, and permits only separately listed RFC1918
literal origins outside loopback. This removes DNS resolution from those
requests. Exact scheme and port matter. Existing configured DNS-name runtimes
must be updated deliberately. Probe tests cover the transport options and real
HTTP integration uses a mock. No arbitrary target or production provider tested.

PDF extraction now limits input, aggregate decompression, stream count and
output. Encrypted files stay unindexed. Documents and prompts enter storage
and rendering as data. Safe Markdown and CSV controls are present and covered
in existing tests. Automated exploit or penetration testing was outside this
audit. Rich PDF format fidelity, full rate-limit/load coverage and exhaustive
redaction verification remain open.
