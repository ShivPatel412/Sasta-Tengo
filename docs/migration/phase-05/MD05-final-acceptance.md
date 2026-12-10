# MD-05 Experience Management — Final Acceptance

Date: 2026-12-09.
**PASS — MD-05 ready for separate deployment approval. No push or deployment executed.**

## Executive summary

Completed MD-05 (`MD-05-01` through `MD-05-09`) on branch `feature/phase5-md03-md05`, preserving all existing `experience` table rows, `experienceSchema` contracts, and `/api/v1/experience` public rendering while delivering career summaries, extended role attributes, chronological timelines, skills directories, achievements/certifications/references, portfolio previews, and formula-safe CSV/JSON exports.

- **Unit & Regression Tests**: **460 PASS / 0 FAIL** (`npm test`, including `tests/md05-experience.test.mjs`).
- **Isolated MySQL 8.4 & HTTP API Acceptance**: **18 PASS / 0 FAIL** (`tests/phase5-md05-acceptance.mjs`) across writable and read-only containers, verifying auth gates, cross-origin/read-only enforcement, public `/api/v1/experience` contract integrity & zero private reference leakage, optimistic version checks (`409`), and JSON/CSV export with CWE-1236 formula neutralization.
- **Playwright Chromium Acceptance**: **PASS** (`tests/phase5-md05-browser.cjs`) — inert XSS rendering, Career Timeline / Skills Directory / Achievements & Certifications tabs, Extended Editor + Portfolio Card Preview pane, and 0 horizontal overflow across Desktop (`1440x960`), Tablet (`768x900`), and Mobile (`390x844`) in Light and Dark themes (`0` page errors, `0` 5xx responses).
- **Next.js Production Build**: `npm run build` succeeded cleanly.
- **Production Protection**: `diff -u` of `production-before.txt` and `production-after.txt` confirmed zero changes to production containers.

## Implemented scope

| Task ID | Scope | Evidence |
|---|---|---|
| MD-05-01 | System audit | Reused `experience` schema, `experienceSchema`, `serialize`, `public-api.mjs` |
| MD-05-02 | Experience dashboard | `getExperienceOverview` live database metrics for roles, tenure months, distinct skills, achievements, certifications |
| MD-05-03 | Extended editor | Transactional writes across `experience` and `next_experience_profiles` with employment type, responsibilities, dates, location, optimistic locks |
| MD-05-04 | Career timeline | Chronological timeline ordered with current roles first (`is_current DESC, start_date DESC`) and tenure calculation |
| MD-05-05 | Skills management | Aggregated skill matrix across roles with clickable timeline skill filtering |
| MD-05-06 | Achievements & refs | Structured `measurable_achievements`, safe-URL `certifications`, and private-only `supporting_references` |
| MD-05-07 | Portfolio presentation | Live portfolio card preview and manual `portfolio_visibility` state (`draft_private`, `preview_ready`, `published_intentional`) without changing production |
| MD-05-08 | Experience export | `/api/admin/experience-workspace/export?format=json|csv` reusing `sanitizeCsvCell` (CWE-1236) |
| MD-05-09 | Acceptance | Full regression, real DB, HTTP API, Playwright Chromium, and public compatibility checks passed |

## Database migration (additive, isolated test DB only)

- `scripts/029-md05-experience.sql`:
  - Creates `next_experience_profiles` (1:1 keyed by `experience_id`) leaving `experience` table 100% additive/untouched.
- Registered in `lib/database-setup.mjs` and rate limits in `lib/rate-limit.mjs` (`md05-experience-read` = 120, `md05-experience-write` = 60).

## Known limitations

- **Fresh backup restoration**: Remains unverified (carried forward).
- **Full host monitoring**: Remains deferred to MD-16.

## Evidence logs

- [API & MySQL Acceptance Output](md05/api-acceptance.txt)
- [Playwright Browser Output](md05/browser-acceptance.txt)
- [Production Before Snapshot](md05/production-before.txt) / [After Snapshot](md05/production-after.txt)
