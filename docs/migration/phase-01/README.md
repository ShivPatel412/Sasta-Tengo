# Phase 1 • Sasta-Tengo Studio audit

Evidence collected on 7 December 2026 IST through SSH into Shiv, read-only Docker and SQL inspection, public HTTP probes, GitHub metadata, and anonymous Playwright Chromium at 1440 × 900.

- [Infrastructure, ingress and databases](infrastructure.md)
- [Vercel baseline and parity matrix](feature-parity.md)
- [Tracked routes and environment variable names](source-inventory.md)
- [Studio sign-in](screenshots/studio-dashboard.png), [apex homepage](screenshots/apex-homepage.png), [Vercel deployment paused](screenshots/vercel-unavailable.png)

| Stage | Acceptance |
|---|---|
| ST-01 | Studio origin and database verified. Apex Worker identified. Exact Hyperdrive upstream, authoritative DNS records, managed Compose files and authenticated ServerOS history remain unverified. |
| ST-02 | Vercel availability and source reference documented. Newest successful Vercel commit in the sample identified. Production alias assignment, Project Settings and original authenticated visuals remain unverified. |
| ST-03 | Current functional evidence, regressions and unavailable integrations classified. Authenticated visual parity remains unverified. |

## Recommended repair sequence

1. Recover the last successful Vercel deployment ID, source SHA, production variable names, route settings and historical screenshots or archived build. Obtain the home ServerOS release history and effective configuration.
2. Reconcile the split data sources. Compare IDs, storage references and queue ownership with scoped read-only access. Verify database-and-media restores before moving data.
3. Build a revision-labelled Studio candidate on an isolated database and hostname. Exercise owner login/logout, compare dashboard modules and capture matching screenshots.
4. Restore Gaming Studio media and n8n handoffs, then project automation, job hunting, leads and notifications. Validate integrations with synthetic inputs and disabled external delivery.
5. Rehearse release and data rollback. Obtain separate approval before deployment or enabling writes.

No production writes, deployments, container changes, service restarts, DNS changes or Vercel changes were made.
