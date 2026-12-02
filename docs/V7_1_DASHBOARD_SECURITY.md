# V7.1 dashboard security

Existing session, origin, rate-limit and read-only gates remain in place. Input is bounded and restricted to canonical HTTPS YouTube video identities. The website calls a fixed hosted endpoint without following redirects. n8n uses native Header Auth and restricts all worker command arguments to fixed actions, UUIDs, 11-character video IDs and numeric execution IDs. The worker validates the same boundaries, stores private records with restricted permissions, and executes the existing local-only worker interface. The OS timer and per-job locks serialize dispatch.

The dashboard projects bounded worker diagnostics and does not load raw logs, paths, credentials or unverified assets. New publishers cannot be called through the API and both public publisher workflows remain inactive. A POST without a credential returned HTTP 403 at the published n8n webhook. All 24 CDX-12 protected file hashes matched the stored deployment baseline. No protected file was edited.

Remaining checks include auth with a live website session, safe private preview delivery on an eligible asset, and end-to-end signed QA and receipt verification.
