#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
state="$HOME/.local/state/sasta-tengo/db14"
ctx=$(mktemp -d "$state/image.XXXXXX")
trap 'rm -rf "$ctx"' EXIT
git archive HEAD | tar -x -C "$ctx"
test -f .next/BUILD_ID
cp -a .next "$ctx/.next"
# Only the private build context permits the already compiled output.
sed -i '/^\.next$/d' "$ctx/.dockerignore"
rev=$(git rev-parse HEAD)
cat > "$ctx/Dockerfile.db14" <<EOF
FROM sasta-tengo-be01-ci:staging
USER root
RUN rm -rf /app/.next /app/app /app/lib /app/hosting /app/tests
COPY --chown=node:node . /app/
LABEL org.opencontainers.image.revision="$rev"
ENV MIGRATION_READ_ONLY=1 MAIL_DELIVERY_ENABLED=0
USER node
EOF
docker build --pull=false --network=none -f "$ctx/Dockerfile.db14" -t sasta-tengo-db14:verified "$ctx"
docker run --rm --pull=never --network none --entrypoint sh sasta-tengo-db14:verified -c 'test -f /app/.next/BUILD_ID'
docker image inspect sasta-tengo-db14:verified --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' > docs/migration/phase-03/db14/image-id.txt
