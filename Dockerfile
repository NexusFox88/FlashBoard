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

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=4170 DATA_DIR=/data STATIC_DIR=/app/apps/playground/dist
WORKDIR /app
COPY --from=dependencies /app/ ./
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/connectors ./apps/connectors
COPY --from=build /app/apps/playground/dist ./apps/playground/dist
COPY --from=build /app/packages/schema/dist ./packages/schema/dist
COPY --from=build /app/packages/client/dist ./packages/client/dist
COPY --from=build /app/packages/react/dist ./packages/react/dist
COPY --from=build /app/packages/cli/dist ./packages/cli/dist
COPY --from=build /app/packages/cli/templates ./packages/cli/templates
COPY LICENSE ./LICENSE
COPY scripts/backup.mjs scripts/rotate-connection-key.mjs scripts/metadata.mjs ./scripts/
RUN mkdir /data && chown node:node /data && chmod 700 /data
USER node
EXPOSE 4170
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4170)+'/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "apps/server/dist/index.js"]
