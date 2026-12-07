# Phase 3 • Studio frontend and authentication

## ST-09 • Visual parity

The Studio Compose recipe now defaults MASTER_DASHBOARD_ENABLED to 1. The running public app has that flag unset, so it selects the alternate workspace even though it contains the original master UI. The recipe change selects the existing master layout, dashboard stylesheet, palette and navigation. The Phase 1 reference is 37ef8888ea759d927364a4cdbfae9576e97fe392, the newest successful Vercel build identified in that audit. Both Git revisions were rebuilt offline from their cached dependency sets and exercised with the same synthetic records. The historical build is a source reconstruction. Vercel returned DEPLOYMENT_DISABLED, so the deployed build's authenticated screenshot and original project settings remain unavailable.

| Playwright comparison | Historical source | Studio candidate |
|---|---|---|
| Desktop overview, 1440 × 900 | [Baseline](screenshots/baseline-desktop.png) | [Candidate](screenshots/studio-desktop.png) |
| Tablet overview, 820 × 1180 | [Baseline](screenshots/baseline-tablet.png) | [Candidate](screenshots/studio-tablet.png) |
| Mobile overview, 390 × 844 | [Baseline](screenshots/baseline-mobile.png) | [Candidate](screenshots/studio-mobile.png) |
| Desktop project cards | [Baseline](screenshots/baseline-projects.png) | [Candidate](screenshots/studio-projects.png) |
| Desktop contacts table | [Baseline](screenshots/baseline-contacts.png) | [Candidate](screenshots/studio-contacts.png) |
| Desktop light palette preview | [Baseline](screenshots/baseline-palette.png) | [Candidate](screenshots/studio-palette.png) |

Playwright reported zero changed pixels across the three overview viewports and the projects view. The contacts and light palette previews differed by 74 and 33 pixels respectively out of 1,296,000, with a maximum difference of one level per RGB channel. The final run recorded 16 browser checks and 12 authenticated module routes. Focused unit tests passed 30 of 30. No uncaught browser exceptions or failed local asset responses were observed. The source uses a configurable appearance palette. It has no separate dark/light mode switch. The test exercises its default palette and existing light color preview without saving any production settings. No existing styles or assets were replaced.

## ST-10 • Dashboard functionality

| Original source routes or feature | Staging scope |
|---|---|
| Overview and statistics | Authenticated view renders and submissions chart section is visible. |
| Projects, types, approvals and tasks | Route shells and project tabs render. Verified pagination, search, editor dialog open/close and tab navigation. Actual GitHub job dispatch remains unverified. |
| Forms, contacts, CRM and appointments | Route shells render. Verified contacts and appointment filters using synthetic contacts and a pending booking. Production database write gate remains on. |
| Experience and workspace | Experience route and workspace navigation render. The historical catch-all treats workspace as the main shell and shows separate task and lead panels. |
| Gaming Studio and Job Hunter | Their source-defined pages render. Vercel-era private media, Gaming worker callbacks, Google Picker and Supabase services were unavailable to exercise. |
| Agents, workflows, YouTube and services routes | The historical page explicitly redirects them to overview. The candidate preserves that behavior. The old Control Room is linked from the alternate dashboard, and its external authenticated service was outside this staging test. |
| Settings | The original palette controls render and update the preview. Verified reset. No new theme toggle or module was added. |

## ST-11 • Authentication

The staged HTTPS test used synthetic owner and non-owner users on an internal Docker network with separate databases. It exercises anonymous route rejection, login, reload, logout, session expiration, host-only Secure/HttpOnly/SameSite=Strict cookies, sibling-host isolation, cross-origin rejection and the login rate limit. Authentication code was retained. Real user sessions, production dashboard writes, and external integrations were outside this acceptance.

See [Playwright output](staging-results.txt), [focused unit test output](unit-results.txt), [staging runner](run-stage.sh), and [browser checks](browser-stage.cjs). The runner uses cached browser and app images, takes only a schema export from the live database, and populates its isolated databases with synthetic records. The original historical snapshot is never loaded with production account credentials.
