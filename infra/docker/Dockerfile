# syntax=docker/dockerfile:1
# Three images from one file: api (also the worker), migrate, and web.
FROM node:24-trixie-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY . .
RUN npm run build

# What the running API needs from npm. The Prisma command line is an optional peer of its client, so `--omit=dev` alone keeps it;
# without the devDependencies nothing asks for it, and `prune` removes it. Versions still come from package-lock.json.
FROM deps AS api-deps
RUN npm pkg delete devDependencies \
 && npm pkg delete devDependencies --workspace @devtrack/api \
 && npm pkg delete dependencies devDependencies --workspace @devtrack/web \
 && npm prune --ignore-scripts --no-audit

# The migrations need the Prisma command line and nothing else.
FROM deps AS migrate-deps
RUN npm pkg delete dependencies devDependencies \
 && npm pkg delete dependencies devDependencies --workspace @devtrack/web --workspace @devtrack/shared \
 && version=$(node -p "require('./apps/api/package.json').devDependencies.prisma") \
 && npm pkg delete dependencies devDependencies --workspace @devtrack/api \
 && npm pkg set "dependencies.prisma=$version" --workspace @devtrack/api \
 && npm prune --ignore-scripts --no-audit

# npm and yarn are not needed to run Node, and their own dependencies would only add findings to the scans.
FROM node:24-trixie-slim AS runtime
RUN rm -rf /usr/local/lib/node_modules /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn* /usr/local/bin/corepack
WORKDIR /app/apps/api
ENV NODE_ENV=production
USER node

FROM runtime AS api
COPY --from=api-deps /app/node_modules /app/node_modules
COPY --from=build /app/apps/api/package.json ./
COPY --from=build /app/apps/api/dist ./dist
ENV API_HOST=0.0.0.0 METRICS_PORT=9464
ARG VERSION=unknown
ENV APP_VERSION=$VERSION
EXPOSE 4000 9464
# The worker is the same image with another command: node dist/worker.js
CMD ["node", "dist/server.js"]

FROM runtime AS migrate
COPY --from=migrate-deps /app/node_modules /app/node_modules
COPY apps/api/package.json apps/api/prisma.config.ts ./
COPY apps/api/prisma ./prisma
CMD ["node", "/app/node_modules/prisma/build/index.js", "migrate", "deploy"]

# nginx from Alpine's packages: on 27 December 2026 the published nginx images still had critical findings that Alpine had fixed.
FROM alpine:3.24 AS web
RUN apk add --no-cache nginx curl && apk upgrade --no-cache
COPY infra/docker/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
