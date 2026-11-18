# Bon Plan API, which also serves the admin SPA at /admin.
# Runs TypeScript directly with Node 24 type stripping: no compile step. Workspace packages stay
# symlinked outside node_modules, which Node requires for type stripping.
FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY packages/contracts/package.json packages/contracts/
COPY packages/sdk/package.json packages/sdk/
COPY tools/importers/package.json tools/importers/

FROM base AS admin
RUN pnpm install --frozen-lockfile --filter "@kapi/bonplan-admin..."
COPY packages/contracts packages/contracts
COPY apps/admin apps/admin
RUN pnpm --filter @kapi/bonplan-admin build

FROM base AS runtime
ENV NODE_ENV=production PORT=4100 ADMIN_DIST_DIR=/app/admin-dist
RUN pnpm install --frozen-lockfile --prod --filter "@kapi/bonplan-api..."
COPY packages/contracts packages/contracts
COPY apps/api/src apps/api/src
COPY apps/api/drizzle apps/api/drizzle
COPY --from=admin /app/apps/admin/dist /app/admin-dist
WORKDIR /app/apps/api
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/server.ts"]
