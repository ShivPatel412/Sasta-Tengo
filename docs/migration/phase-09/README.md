# Phase 9 • Deployment and rollback gate

## ST-28 • Automatic deployment

The GitHub workflow runs frozen pnpm install, unit tests and build. The repository defines neither a standalone lint gate nor a TypeScript check. Existing integration runners are local, and the workflow does not expose a verified ServerOS promotion gate. The remote branch, revision-labelled reconstructed images and unlabelled live container are recorded in [revision evidence](revisions.txt). The managed ServerOS settings and deploy history were unavailable through the scoped SSH account. A GitHub-to-ServerOS push was not authorized or attempted, so automatic deployment remains unverified.

The intended pipeline binds the incoming event to an exact immutable SHA and verifies it equals the approved branch tip. Run locked dependency installation, lint and type checks once configured, unit and isolated HTTP integration tests, then build a revision-labelled image. Start a new service on a private network, run health and response-contract probes, and switch the Studio router only if the candidate passes. Retain the old running service, pinned image, effective configuration and paired database/media backup. Require a deployment lock and record the source SHA, image digest, results, previous route and rollback decision. Compose up on the live app is not evidence of zero downtime.

## ST-29 • Rollback

The [isolated rehearsal](rollback-stage.sh) uses disposable MySQL, two retained Next.js builds and an internal Traefik router. [Observed results](rollback.txt). Phase 8 independently restored the encrypted DB and media snapshot from E:. Managed ServerOS rollback and Windows/WSL disaster recovery were not exercised.

Before an approved release capture the current route and container image by digest and copy the effective app configuration into the protected backup process. On a failed gate leave the route unchanged. On a failing promotion restore the prior dynamic router configuration, verify the previous image and API payload, and keep writes disabled. Recover data only in a fresh target using the paired verified backup and reconcile any accepted writes before switching. Reverting Git or the image leaves data changes in place. No push, webhook change or production rollback occurred.
