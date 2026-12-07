# Phase 6 • Routing and data sources

| Host | Observed origin |
|---|---|
| shivpatel.in and www | Cloudflare Worker, corroborated by Wrangler routes and matching Worker preview in Phase 1. Local tunnel falls through and local Traefik returns 404. |
| studio | Cloudflare Tunnel rule 5 directly to loopback 13003, then Next.js container port 3000 and MySQL on sasta-db-net. Local Traefik returns 404. |
| media | Tunnel rule 2 to loopback 8090, with a listening origin. Host root timed out in one probe. An unknown API path returned 404. Signed media content requires an approved fixture. |
| n8n | Tunnel rule 0 to HTTPS localhost 443. Local Traefik returned 200. n8n is on traefik-net and has a host-wide 5678 mapping. |
| serveros | Tunnel rule 6 to HTTPS localhost 443 and Traefik ServerOS router. Shiv resolves the name to loopback and returns 302. External administrative access policy was not verified. |
| api | No Shiv resolution and no specific ingress or local router observed. |

See [origins](origins.txt), [API comparison](consistency.txt), [edge recheck](edge-recheck.txt) and [staging proxy test](staging.txt). Intermittent edge timeouts were recorded. Public project JSON matches loopback Studio, with IDs 1–3. Apex has IDs 2–7 and six media references versus none in Studio's public payload. Both report three categories and zero featured projects. Public apex intentionally hides admin APIs. The data discrepancy still requires the Phase 2 reconciliation gate.

ST-18 is partial pending authoritative zone records, managed edge settings, public media proof and management access policy. ST-19 staging verified TLS transport with a test certificate, host separation, forwarded HTTPS and POST forwarding. Trusted origin certificate chain, Cloudflare cache policy and WebSocket behavior remain unverified. ST-20 verified the discrepancy and left both databases untouched.

An approved rollout should attach only Studio and Traefik to a dedicated frontend network, keep MySQL private, configure a trusted origin certificate and hostname router, and test cookies, media and APIs on an isolated hostname. Preserve email DNS. To roll back, restore the existing Studio tunnel origin http://127.0.0.1:13003 and its saved rule, then verify public login and the API fingerprint. No production routing configuration changed.
