# Task 18 — Vercel dependency audit

Date: 2026-12-11. Audit status: PARTIAL (read-only connector audit completed; historical Vercel inventory and full runtime/source inspection unavailable). Studio production PostgreSQL acceptance remains GO; Vercel retirement is NO-GO. No infrastructure changes made.

## Evidence and classification

- Already migrated: Studio production runs the self-hosted Next.js Docker image sasta-tengo-postgres:feecede on port 13004 with PostgreSQL writes active, according to FINAL-MIGRATION-ACCEPTANCE.md at 2681b66c0538d1079be6083bc8bc2508d42d03ff. Inspected package.json, Dockerfile and next.config.mjs at this commit: no direct Vercel SDK or Blob SDK dependencies, frozen pnpm build and Node Next.js start. No Vercel-specific rewrite in inspected Next config. Supabase CSP allowance remains, not proof of runtime use.
- Unresolved: vercel.json and guessed CI/media file paths could not be fetched. Default-branch GitHub searches for vercel.app, blob.vercel-storage.com, VERCEL and CRON_SECRET returned no results; this is not a complete migration-branch search. Full environment-name inventory, CI integration and authentication callback audit remain unverified.
- Unresolved: Vercel connector lists Sasta Tengo team but zero visible projects in both team and default scope; cannot verify project linkage, historical deployments, Blob inventory, environment settings or cron configuration. Do not infer deletion or absence.
- Already migrated for inspected media references: read-only SQL scan of production sasta.projects, studio_photos and studio_drafts returned zero rows matching vercel.app, vercel-storage.com or vercel-dns. Existing local media acceptance documented separately. This is not an object inventory or verification of every URL and file; historical asset recovery remains unresolved.
- Still required in current routing: Cloudflare Worker shivpatel-public on shivpatel.in/*; apex proxied CNAME still points to dfd420594bf3753a.vercel-dns-017.com. Studio proxied CNAME points to shiv-wsl tunnel. No explicit www A/AAAA/CNAME found in returned DNS records. Downloaded Worker response limited to 10,000 characters; returned portion references https://studio.shivpatel.in and contains no Vercel reference. Full source/fallback behavior unverified. Keep apex DNS and Worker unchanged until separate routing acceptance.
- Already migrated for inspected workflows: 10 of 11 targeted workflow definitions retrieved (JOB-00 through JOB-06, PORT-01, PORT-02, Gaming master); none contain matching Vercel app/storage/API/DNS host strings in node parameters. JOB-UI definition inaccessible although active state previously verified. Not a workspace-wide audit. JOB-01 discovery every two hours and recovery every 15 minutes, JOB-05 daily check, PORT-02 hourly schedule verified. Historical Vercel cron parity unresolved.
- Live n8n: JOB-01 execution 163067 (2026-12-11 05:52 UTC, 2.36s) success; backlog recovery branches for score/resume/application succeeded with empty unpack outputs. Read-only production SQL shows zero jobs and scores. This is not a new discovery or live AI scoring acceptance. PORT-02 last two reported runs 163054 and 163023 succeeded.

## Future retirement gates (not authorized in this audit)

1. Obtain correct Vercel project/account inventory, export historical Blob objects and cron/env metadata without exposing secrets; reconcile media and all historical jobs. If unavailable, record explicit operator deferral.
2. Inspect complete migration-branch source, CI, runtime environment variable names, callback configuration, complete deployed Worker and all relevant workflow definitions.
3. Plan apex/www self-hosted routing, preserve mail DNS, compare apex and Studio content/asset identities, validate complete public/authenticated responses and callbacks, document rollback.
4. Verify required historical cron replacements and live discovery/AI execution within approved usage limits.
5. Only after acceptance and explicit operator approval detach Vercel Git/domain linkage. Retain historical data until separate deletion approval. Do not delete MySQL or roll back blindly after PostgreSQL writes. Historical Supabase recovery remains deferred.

Audit only: no DNS, Worker, deployment, runtime, workflow or database modifications. Documentation commit is the only requested write.
