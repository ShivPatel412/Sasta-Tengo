# ST-02 and ST-03 • Vercel baseline and parity

The original project URL returns HTTP 402 and DEPLOYMENT_DISABLED. GitHub main is 195c2c710e165dcb5d30c130ac9949e29d69be73. Its Vercel check failed with “Account is blocked.” The unauthenticated GitHub deployment list was empty. Among the ten newest main commits checked, the newest successful Vercel status was 37ef8888ea759d927364a4cdbfae9576e97fe392 on 4 December 2026 at 01:52 IST. All five newer commits returned “Account is blocked.” Use 37ef8888 as the best historical source baseline. The status confirms a completed Vercel deployment. Its production alias assignment and the exact historical project settings are still unverified. [Vercel deployment record](https://vercel.com/sasta-tengo/sasta-tengo/Hcs3YFGNkQs4m4cws6mrgvR43vmH) The captured Vercel screen shows a paused deployment. Original authenticated dashboard screenshots require an authorized archive or functioning preview.

The source uses Next.js, pnpm install --frozen-lockfile and pnpm build. Vercel's tracked configuration declares no cron. Deployment docs propose a scheduled bearer-authenticated notification job. Authentication uses origin checks and MySQL-backed cookie sessions. Next config includes security headers and a development-only rewrite. Vercel-managed redirects, rewrites, schedules and variable names are unverified. Source includes MySQL over TLS, Vercel Blob for project and private Studio media, Supabase for Job Hunter, SMTP, GitHub automation, Google Picker and n8n worker dispatch/callbacks.

The historical dashboard catch-all composes the main workspace, appearance preferences, management panels, project approvals, Funny Reels, Gaming calibration/execution/publishing and Job Hunter. Comparing 37ef8888 with the ServerOS source identifies changes in Funny Reels, Gaming calibration, project approvals and the workspace shell, and in the admin, public, project job and media routes. These source changes are candidates for the visual and functional comparison after recovery.

| Feature | Original-design source and live evidence | Current status |
|---|---|---|
| Public portfolio, hire and privacy | Next.js pages. Both live origins return 200. Chromium renders apex homepage. | WORKING |
| Projects and services reads | MySQL APIs return 200 on both domains. Apex has six projects, Studio three and both have zero services. | PARTIAL |
| Dashboard entry | Apex redirects to Studio. Studio dashboard and representative nested paths return 200. Chromium renders sign-in. | WORKING |
| Admin login, logout and sessions | Cookie sessions. Studio HTTPS origin and admin variable configured. Anonymous calls return 401. No live authentication attempted. | PARTIAL |
| Authenticated appearance/navigation | Dashboard modules and CSS remain in source. Historical and current protected views unavailable in this audit. | UNVERIFIED |
| Project/category CRUD and ordering | Source has admin API. Studio reads and draft rows present, migration write gate active. | PARTIAL |
| Contact/project requests | Studio writes gated. Worker has its own handler. No submissions performed. | PARTIAL |
| Appointment booking | Booking page returns 200. Both sources have zero services; Studio write gate active. | BROKEN |
| Project media | Local adapter and persistent mount replace project Blob. Public historical asset parity and end-to-end upload unverified. | PARTIAL |
| Vercel Blob | Source used Blob, including private Reels. Current ServerOS source removes Blob and runtime has no Blob token. | MISSING |
| Gaming Studio/private Reels | Protected API and dashboard shell present. Dispatch, callback and n8n settings absent. Checked V7 asset/event tables empty. | BROKEN |
| Google Picker | Relevant variables absent in runtime. Build-time settings are unverified. | UNVERIFIED |
| Job Hunter | Route shell present. Supabase URL and secret absent. | MISSING |
| Workspace/control room | Workspace shell resolves. Task and snapshot tables empty, snapshot path and push key absent. | PARTIAL |
| Leads/WhatsApp | MySQL conversation table empty, checked integration configuration absent. | MISSING |
| GitHub project automation | Three drafts exist. Automation key absent, auto-publish off. | PARTIAL |
| Notifications | Outbox present and empty, anonymous worker requests return 401, delivery off and cron auth absent. | PARTIAL |
| Invitation/RSVP | Invitation routes redirect on both origins. Destination behavior and RSVP not tested. | UNVERIFIED |
| Transactions and rate limiting | MySQL reads and write gate confirmed. No production mutation or load test. | UNVERIFIED |

Public sources [Studio](https://studio.shivpatel.in/dashboard/login), [apex](https://shivpatel.in/), [Vercel](https://sasta-tengo-six.vercel.app/), [GitHub main](https://github.com/ShivPatel412/Sasta-Tengo/tree/main) and [ServerOS deployment branch](https://github.com/ShivPatel412/Sasta-Tengo/tree/serveros-deployment).
