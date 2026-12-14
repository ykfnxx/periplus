# OpenDAL's Linux native binding requires glibc 2.38 or newer.
FROM node:22.23.0-trixie-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_PERIPLUS_APP_URL
ARG NEXT_PUBLIC_PERIPLUS_MANUAL_RECEIPTS
ARG PERIPLUS_RELEASE_SHA=development
ENV NEXT_DEPLOYMENT_ID=$PERIPLUS_RELEASE_SHA
RUN node scripts/ci-env.mjs \
  && npx prisma generate \
  && npm run build \
  && npx esbuild scripts/create-invite.ts --bundle --platform=node --format=esm --external:@prisma/client --outfile=.next/standalone/scripts/create-invite.mjs \
  && node -e 'const fs=require("node:fs"); const p=JSON.parse(fs.readFileSync(".next/standalone/package.json","utf8")); p.scripts={...p.scripts,"invite:create":"node scripts/create-invite.mjs"}; fs.writeFileSync(".next/standalone/package.json",JSON.stringify(p,null,2)+"\n")' \
  && node scripts/stage-prisma-migrate.mjs /app/migrate-deps

FROM base AS runtime
ENV NODE_ENV=production PORT=3001 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
ARG PERIPLUS_RELEASE_SHA=development
ENV PERIPLUS_RELEASE_SHA=$PERIPLUS_RELEASE_SHA NEXT_DEPLOYMENT_ID=$PERIPLUS_RELEASE_SHA
# Keep the private GHCR package independent of the public source repository.
LABEL org.opencontainers.image.revision=$PERIPLUS_RELEASE_SHA
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/content ./content
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/prisma.config.ts ./prisma.config.ts
COPY --from=build --chown=node:node /app/config ./config
COPY --from=build --chown=node:node /app/migrate-deps/node_modules ./node_modules
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e 'fetch("http://127.0.0.1:"+process.env.PORT+"/api/livez").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "server.js"]
