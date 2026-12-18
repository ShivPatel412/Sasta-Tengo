FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN npm install -g pnpm@11.13.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

RUN pnpm install --frozen-lockfile

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV WORKSPACE_ALLOW_MIGRATION=0
ENV PROJECT_ALLOW_MIGRATION=0
ENV MIGRATION_READ_ONLY=1
ENV LOCAL_PREVIEW=0

RUN pnpm build

# Collector integration tests require Python. Keep it out of the application runtime.
FROM builder AS qa
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*
CMD ["npm", "test"]

FROM node:22-bookworm-slim AS runner

ARG SOURCE_REVISION=unknown
LABEL org.opencontainers.image.revision=$SOURCE_REVISION

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV MAIL_DELIVERY_ENABLED=0
ENV MIGRATION_READ_ONLY=1

COPY --from=builder --chown=node:node /app /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=15s --start-period=120s --retries=3 CMD ["node","scripts/phase4/container-health.mjs"]

CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
