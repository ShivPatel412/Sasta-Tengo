# ST-01 • Infrastructure and data sources

| Domain | Route and evidence | Database |
|---|---|---|
| studio.shivpatel.in | Cloudflare proxy → Shiv cloudflared rule #5 in /etc/cloudflared/config.yml → HTTP 127.0.0.1:13003 → serveros-sasta-tengo-app-1:3000. Public and loopback dashboard HTML and projects JSON fingerprints match. | shiv-master-mysql:3306 / shiv_master_local over internal sasta-db-net. |
| shivpatel.in | Cloudflare → shivpatel-public Worker. Wrangler declares the route and the Worker preview returned identical projects and services JSON. Apex dashboard paths redirect to Studio. | Worker source binds Hyperdrive. Hosting documentation records existing MariaDB over verified TLS. The deployed upstream hostname and schema remain unverified. |
| www.shivpatel.in | Cloudflare proxy and HTTP 200. Wrangler declares the same Worker route. The www projects API matches apex and the Worker preview. Authenticated attachment unverified. | Same Worker by declared configuration. |
| sasta-tengo-six.vercel.app | Vercel edge returned HTTP 402 and DEPLOYMENT_DISABLED. Application origin unavailable. | Historical database and storage binding unverified. |

Public DNS returned 104.21.62.69 and 172.67.221.15 for Studio, apex and www. Authoritative record contents and IDs are hidden behind the proxy. Local cloudflared uses the inspected systemd config and matches apex to HTTP 404. The running Traefik instance has a Docker and dynamic configuration path, but local HTTPS requests with both domain names returned 404, the app is outside traefik-net, and the readable dynamic files contain no matching Studio/apex declarations. The observed Studio tunnel bypasses Traefik. Cloudflare Zero Trust was not accessed.

## Live application and history

- WSL2 host Shiv. Compose project serveros-sasta-tengo, service app. Container 45052049556e22567bdca8ca7ff13d5478d80cdd76114fb3703868f942a5c584 started 7 December 2026 21:39:35 IST, healthy with zero restarts. Image sha256:8b2da2cfb665c4f0e3570164a84fcdbbeef5329d21e961be4b9ef8408ba7b28a. Node v22.23.5 and Next.js 16.4.5. Checked-in Dockerfile uses a Node 22 multi-stage build and runs next start as node.
- Docker labels identify /var/lib/serveros/apps/sasta-tengo/compose/compose.yaml. SSH could not read the managed directory and the local ServerOS frontend redirected anonymous requests. Effective runtime came from Docker. Authenticated configuration and release history remain unavailable.
- The live image has no revision label. Seven sampled files match both 40a1b64 and remote serveros-deployment at 7671e3342e9d351df7adfe0371d6a79f4dfa0906. Git history and retained image tags show prior local checkpoints. They do not identify the exact live commit or deployment order.
- Live flags include APP_ORIGIN=https://studio.shivpatel.in, MIGRATION_READ_ONLY=1, LOCAL_PREVIEW=0, MAIL_DELIVERY_ENABLED=0, TRUST_CF_CONNECTING_IP=0 and PROJECT_AUTOMATION_AUTO_PUBLISH=0. The app joins sasta-db-net and serveros-sasta-tengo_frontend. The 30-minute app log sample contained five lines, one ready message and no counted errors or warnings.

## Data inventory

- Studio MySQL 8.4 has 35 base tables. Read-only SQL found 3 projects, 3 categories, 0 services, 0 contacts, 0 appointments, 2 session rows, 0 outbox rows and 3 project automation drafts. Checked workspace, leads, control snapshot and V7 asset/event tables exist and are empty. The session rows do not verify login. The internal database session uses plaintext, the host port is loopback-only and the data volume is shiv-master-mysql-data.
- Studio mounts /home/patelsastatengo/server-data/sasta-tengo/media at /app/media. A local projects media directory exists. Old asset references and restoration remain unverified.
- Live Worker read results show 6 projects and 0 services. Studio returns 3 and 0. Separate response data demonstrates divergence. The actual upstream schema and reason for divergence require corroboration.
- Vercel-era source expects a MySQL-compatible provider and Blob, with Hostinger mentioned as a possible MySQL provider. The actual historical bindings remain unverified. Supabase is a distinct Job Hunter dependency. Its URL and secret are absent at Studio runtime.
- ServerOS PostgreSQL and Redis belong to the deployment control plane and are separate from application data.
