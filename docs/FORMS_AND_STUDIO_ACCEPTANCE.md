# Website forms, email and Studio intake acceptance

## Verified live

- Public contact submission: HTTP 201, contact ID 3.
- Public booking/project-request submission: HTTP 201, appointment ID 2.
- Both are clearly marked deployment acceptance tests and remain in the same MariaDB tables read by the dashboard.
- Source records and outbox records were preserved. No customer data was deleted.
- Public submissions run on Cloudflare, independently of the PC.
- Existing SMTP credentials authenticated successfully from Node on the PC, with TLS required.
- Studio is deployed from the isolated dashboard-forms-20261204 release.
- The existing n8n intake credential was reused without rotation and stored owner-only outside the repository.
- Studio intake/actions have a separate authenticated capability. Global dashboard writes remain migration-read-only.
- An authenticated controller probe rejected an empty payload, as expected.
- The explicitly requested 6y23cQpanKA video was accepted as execution 157564, request 83a108f6-a367-42ff-916f-80e0ab3daea1.
- Worker telemetry verified intake and source verification completed and transcription running.
- Gaming REELS-03 and the legacy YouTube publisher remain inactive.
- Regression suite: 264 passed, 0 failed.
- Dashboard production build passed.

The request was submitted through the same production submitGamingVideo function used by the dashboard; it was not a dashboard-only end-to-end acceptance test.
Authenticated browser confirmation of the test records and enabled input remains pending owner confirmation.

## Email: verified external runtime blocker

Real Cloudflare SMTP attempts failed with ESOCKET at CONN:
proxy request failed, cannot connect to the specified address.

An isolated remote Worker reproduced the failure. smtp.hostinger.com resolves to 172.65.255.143 and a Cloudflare IPv6 address. Workers explicitly disallows outbound TCP to Cloudflare-owned addresses.
This is not an SMTP password failure. Certificate validation was not disabled.
Cloudflare documentation: https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#troubleshooting

The two test outbox jobs reached the existing ten-attempt bound without sending; their counters and evidence are preserved.
MAIL_DELIVERY_ENABLED=0 now pauses delivery before querying the outbox or opening SMTP.
The live mail cron schedule was explicitly cleared and verified empty.
Temporary diagnostic credential files were restored/cleared and remote test servers stopped.
Form receipts mean stored successfully; they do not claim email delivery.

Email setup is NOT complete. The owner must choose a supported path:
- An existing HTTP email provider account.
- A secure HTTPS relay on existing Hostinger web hosting.
- A local-PC email worker, explicitly accepting delayed delivery while the PC is off.

No provider account was created, no plan purchased/upgraded, no VPS used.
Do not re-enable the failing SMTP path or weaken TLS.
After a supported provider is configured, verify the provider with real delivery and explicitly recover the two test jobs while retaining their historical failures.

## Deployment and rollback

The prior Studio service backup:
~/.local/share/shiv-dashboard-fallback/studio-before-forms-1796393387711842196.service

The current service references owner-only studio-controller.env and the original protected database configuration, without placing secrets in source.
To revert intake changes, restore that service backup, reload the user systemd manager and restart only Studio. The website and GPU worker do not need to be stopped.
To disable public form writes, set MIGRATION_READ_ONLY=1 in wrangler.public.jsonc and redeploy the Worker.
Keep MAIL_DELIVERY_ENABLED=0 and triggers.crons=[] until the supported email provider passes acceptance.

Build another dashboard release with a new HOSTING_BUILD_ID; never rebuild the active release directory.
