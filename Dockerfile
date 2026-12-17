# OpenDAL's Linux native binding requires glibc 2.38 or newer.
FROM node:22.23.0-trixie-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS source
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_PERIPLUS_APP_URL
ARG NEXT_PUBLIC_PERIPLUS_MANUAL_RECEIPTS
ARG PERIPLUS_RELEASE_SHA=development
ENV NEXT_DEPLOYMENT_ID=$PERIPLUS_RELEASE_SHA
FROM source AS web-build
ENV NEXT_PUBLIC_PERIPLUS_SHOW_MOCK_ACCOUNTS=false
RUN find app/api -mindepth 1 -maxdepth 1 ! -name docs ! -name livez -exec rm -rf {} + \
  && rm instrumentation.ts \
  && npm run build

FROM source AS api-deps
RUN node scripts/ci-env.mjs \
  && npx prisma generate \
  && npx esbuild scripts/create-invite.ts --bundle --platform=node --format=esm --external:@prisma/client --outfile=/app/invite-cli/create-invite.mjs \
  && node scripts/stage-prisma-migrate.mjs /app/migrate-deps

FROM api-deps AS core-build
RUN find app -mindepth 1 -maxdepth 1 ! -name api -exec rm -rf {} + \
  && rm -rf app/api/docs proxy.ts \
  && npm run build \
  && rm -f .next/standalone/.env.local

FROM api-deps AS build
RUN npm run build && rm -f .next/standalone/.env.local

FROM base AS release
ENV NODE_ENV=production PORT=3001 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
ARG PERIPLUS_RELEASE_SHA=development
ENV PERIPLUS_RELEASE_SHA=$PERIPLUS_RELEASE_SHA NEXT_DEPLOYMENT_ID=$PERIPLUS_RELEASE_SHA
# Keep the private GHCR package independent of the public source repository.
LABEL org.opencontainers.image.revision=$PERIPLUS_RELEASE_SHA
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e 'fetch("http://127.0.0.1:"+process.env.PORT+"/api/livez").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "server.js"]

FROM release AS web
COPY --from=web-build --chown=node:node /app/.next/standalone ./
COPY --from=web-build --chown=node:node /app/.next/static ./.next/static
COPY --from=web-build --chown=node:node /app/public ./public
COPY --from=web-build --chown=node:node /app/content ./content

FROM release AS api-runtime
USER root
RUN mkdir /app/uploads && chown node:node /app/uploads
COPY --from=api-deps --chown=node:node /app/prisma ./prisma
COPY --from=api-deps --chown=node:node /app/prisma.config.ts ./prisma.config.ts
COPY --from=api-deps --chown=node:node /app/config ./config
COPY --from=api-deps --chown=node:node /app/migrate-deps/node_modules ./node_modules
COPY --from=api-deps --chown=node:node /app/invite-cli ./scripts
USER node

FROM api-runtime AS core
COPY --from=core-build --chown=node:node /app/.next/standalone ./
RUN npm pkg set 'scripts.invite:create=node scripts/create-invite.mjs'

FROM api-runtime AS runtime
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/content ./content
RUN npm pkg set 'scripts.invite:create=node scripts/create-invite.mjs'
