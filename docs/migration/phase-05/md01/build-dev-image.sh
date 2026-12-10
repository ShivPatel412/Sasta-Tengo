#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
state="$HOME/.local/state/sasta-tengo/md01"
ctx=$(mktemp -d "$state/build.XXXXXX")
trap 'rm -rf "$ctx"' EXIT
git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf - | tar -xf - -C "$ctx"
tar --exclude='.next/cache' -cf - .next | tar -xf - -C "$ctx"
sed -i '/^\.next$/d' "$ctx/.dockerignore"
cat > "$ctx/Dockerfile.md01" <<'EOF'
FROM sasta-tengo:phase5-automation-dev
USER root
RUN rm -rf /app/.next /app/app /app/lib /app/tests /app/scripts
COPY --chown=node:node . /app/
USER node
LABEL sasta.task=md01
ENV MIGRATION_READ_ONLY=1 MAIL_DELIVERY_ENABLED=0 PROJECT_AUTOMATION_AUTO_PUBLISH=0
EOF
docker build --pull=false --network=none -f "$ctx/Dockerfile.md01" -t sasta-tengo:md01-acceptance "$ctx"
docker image inspect sasta-tengo:md01-acceptance --format '{{.Id}}' > docs/migration/phase-05/md01/image-id.txt
