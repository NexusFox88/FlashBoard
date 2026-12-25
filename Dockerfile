# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS native-build
# SQLite's native addon is compiled for this image's Node ABI and architecture.
# Build tools stay in intermediate stages; runtime starts from a fresh slim image.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

FROM native-build AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/playground/package.json ./apps/playground/package.json
COPY apps/showcase/package.json ./apps/showcase/package.json
COPY packages/schema/package.json ./packages/schema/package.json
COPY packages/client/package.json ./packages/client/package.json
COPY packages/react/package.json ./packages/react/package.json
COPY packages/cli/package.json ./packages/cli/package.json
COPY scripts/patch-mysql2.mjs ./scripts/
RUN npm ci
COPY . .
RUN test ! -e .env && test ! -d .git && test ! -d .test-runtime && npm run build

FROM native-build AS dependencies
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/playground/package.json ./apps/playground/package.json
COPY --from=build /app/packages/schema/package.json ./packages/schema/package.json
COPY --from=build /app/packages/client/package.json ./packages/client/package.json
COPY --from=build /app/packages/react/package.json ./packages/react/package.json
COPY --from=build /app/packages/cli/package.json ./packages/cli/package.json
COPY scripts/patch-mysql2.mjs ./scripts/
RUN npm ci --omit=dev && npm cache clean --force

# Optional local connector runtime. No originating BI application dependency.
FROM python:3.12-slim-bookworm AS upstream-python
RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ \
    && rm -rf /var/lib/apt/lists/*
ARG CONNECTOR_PROFILE=base
COPY apps/connectors/requirements.lock apps/connectors/requirements-trino.lock /tmp/
RUN case "$CONNECTOR_PROFILE" in \
      base) requirement=/tmp/requirements.lock ;; \
      trino) requirement=/tmp/requirements-trino.lock ;; \
      *) echo "Unknown connector profile" >&2; exit 1 ;; \
    esac \
    && python -m venv /opt/flashboard-python \
    && /opt/flashboard-python/bin/pip install --no-cache-dir --require-hashes -r "$requirement"

FROM python:3.12-slim-bookworm AS sql-python
COPY apps/sql/requirements.lock /tmp/sql-requirements.lock
RUN python -m venv /opt/flashboard-sql \
    && /opt/flashboard-sql/bin/pip install --no-cache-dir --require-hashes -r /tmp/sql-requirements.lock

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=4170 DATA_DIR=/data STATIC_DIR=/app/apps/playground/dist SQL_PYTHON=/opt/flashboard-sql/bin/python
RUN apt-get update && apt-get install -y --no-install-recommends \
    libexpat1 zlib1g libssl3 libffi8 libbz2-1.0 liblzma5 libsqlite3-0 \
    libreadline8 libncursesw6 libuuid1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=sql-python /usr/local/ /usr/local/
COPY --from=sql-python /opt/flashboard-sql /opt/flashboard-sql
WORKDIR /app
COPY --from=dependencies /app/ ./
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/server/THIRD_PARTY_NOTICES ./apps/server/THIRD_PARTY_NOTICES
COPY --from=build /app/apps/connectors ./apps/connectors
COPY --from=build /app/apps/sql ./apps/sql
COPY --from=build /app/apps/playground/dist ./apps/playground/dist
COPY --from=build /app/packages/schema/dist ./packages/schema/dist
COPY --from=build /app/packages/client/dist ./packages/client/dist
COPY --from=build /app/packages/react/dist ./packages/react/dist
COPY --from=build /app/packages/cli/dist ./packages/cli/dist
COPY --from=build /app/packages/cli/templates ./packages/cli/templates
COPY --from=build /app/packages/cli/deployment ./packages/cli/deployment
COPY --from=build /app/packages/cli/demo ./packages/cli/demo
COPY --from=build /app/packages/cli/oidc ./packages/cli/oidc
COPY LICENSE ./LICENSE
COPY scripts/backup.mjs scripts/rotate-connection-key.mjs scripts/metadata.mjs ./scripts/
RUN mkdir /data && chown node:node /data && chmod 700 /data
USER node
EXPOSE 4170
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4170)+'/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "apps/server/dist/index.js"]

# Explicit preview target; the normal image does not acquire Python dependencies.
FROM runtime AS upstream
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    libexpat1 zlib1g libssl3 libffi8 libbz2-1.0 liblzma5 libsqlite3-0 \
    libreadline8 libncursesw6 libuuid1 libgomp1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=upstream-python /usr/local/ /usr/local/
COPY --from=upstream-python /opt/flashboard-python /opt/flashboard-python
ENV DATA_EXECUTOR=upstream UPSTREAM_PYTHON=/opt/flashboard-python/bin/python
USER node

# Preserve the original default image for existing docker build invocations.
FROM runtime AS default
