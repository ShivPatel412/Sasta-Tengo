# Cloudflare website and local dashboard separation

## Live public website

shivpatel.in and www.shivpatel.in now serve the public Cloudflare Worker.
The website has no local PC or Vercel runtime dependency.
No VPS, purchase, upgrade or publishing activation was used.

The deployment uses Worker routes on the existing proxied hostnames. Existing DNS records were not overwritten.
Only exact apex and www hostnames are routed; n8n and other subdomains are unaffected.
The Cloudflare preview is https://shivpatel-public.shivpatel-studio.workers.dev.

- Homepage, booking, hire and privacy pages returned HTTPS 200.
- Public projects API returned six existing projects; experience returned three.
- Services and education APIs returned valid empty arrays, matching the database.
- Private admin API returned 404.
- /dashboard/login redirects to studio.shivpatel.in/dashboard/login.
- Existing MariaDB is reached via Hyperdrive, using VERIFY_IDENTITY and the trusted ISRG Root X1 CA.
- Hyperdrive query caching is disabled; origin connection limit is five.
- The text-protocol adapter handles Hyperdrive's lack of prepared statements. It keeps mysql2 value escaping and transaction ownership and rejects unknown SQL modes or NO_BACKSLASH_ESCAPES.
- Contact and booking submissions are enabled and verified in the dashboard database. Email delivery remains paused due to the verified Hostinger/Cloudflare TCP restriction; see FORMS_AND_STUDIO_ACCEPTANCE.md.
- Instagram and YouTube publishing remain disabled. No worker workflow was activated.

The initial API deployment failed on Hyperdrive's unsupported prepared-statement protocol. The adapter corrected that failure. The initial SELECT of sql_mode was intercepted without a row by Hyperdrive; SHOW VARIABLES now obtains and validates the actual mode.

## Local dashboard: live

The owner installed hosting/shiv-studio-dashboard.service. Its SHA256 matches the proposed version:
e420892ff7a741f14a63e08481f1434e8d2b3801b9596b165570bde5bf517d1b

The service is active and enabled, listens only on 127.0.0.1:3003 and references the existing owner-only environment file without copying credentials.
The allowed login origin is https://studio.shivpatel.in.
The dashboard starts read-only and uses manual Refresh status.
User lingering was previously disabled and is now enabled so closing the terminal does not stop the dashboard. The PC and WSL must still be running.

The existing shiv-wsl tunnel has an additive studio.shivpatel.in ingress to http://127.0.0.1:3003.
Other ingress entries are unchanged. The original configuration backup is:
 /root/shiv-studio-routing-backups/config-before-studio-1796392155880414678.yml
The backup is owner-only. The new ingress passed cloudflared validation.
A new studio CNAME was created without overwriting an existing record.
cloudflared was restarted and reconnected; n8n /healthz subsequently returned 200.

Live checks:
- studio / redirects (307) to the dashboard.
- studio /dashboard/login is HTTPS 200.
- Unauthenticated /api/admin/funny-reels returns 401.
- Cross-origin login returns 403.
- Same-origin empty login reaches validation and returns 422.
- Main website remains HTTPS 200.
- shiv-master-push, shiv-collector and v7-production-progress timers remain inactive.

Authenticated login, media playback and downloads require the owner's existing session and remain pending owner acceptance. No credentials were requested in chat.

## Deployment commands

    node --test tests/*.test.mjs
    node scripts/hosting/build-target.mjs public
    HOSTING_BUILD_ID=<unique-release> node scripts/hosting/build-target.mjs dashboard
    npx --yes wrangler@4.171.0 deploy --config wrangler.public.jsonc

Builds archive their previous generated target. Live dashboard builds require an explicit deployment step; do not rebuild its directory during active use.

## Rollback

The owner-only route inventory before cutover is saved at:
~/.local/share/shiv-dashboard-fallback/hosting-split-routes-before.json

To revert public traffic, remove ONLY the two new routes pointing to shivpatel-public, after matching their IDs and patterns. This exposes the prior Vercel origin, which remains paused; rollback does not fix Vercel.
To revert a Worker release, deploy the last verified Worker version using Wrangler rollback. Preserve Hyperdrive and certificate resources until their references and retention needs are reviewed.
No database schema or existing records were changed by the migration.
Keep existing fallback services untouched until authenticated studio acceptance passes.
To roll back studio, stop only shiv-studio-dashboard.service, restore the owner-only tunnel configuration backup and restart cloudflared. Review DNS retention before removing the new studio CNAME. User lingering was changed from no to yes; review other user services before reverting it.
