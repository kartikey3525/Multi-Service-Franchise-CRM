FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.11.2 --activate
COPY . .
RUN HUSKY=0 pnpm install --frozen-lockfile
RUN pnpm --filter @crm/api... build
RUN mkdir -p /tmp/api-dist && cp -R apps/api/dist/. /tmp/api-dist/
RUN mkdir -p /tmp/shared-dist && cp -R packages/shared/dist/. /tmp/shared-dist/
RUN cp packages/shared/package.json /tmp/shared-package.json
RUN mkdir -p /tmp/api-migrations && cp -R apps/api/migrations/. /tmp/api-migrations/
RUN cp apps/api/migrate-mongo-config.js /tmp/migrate-mongo-config.js

FROM build AS test
CMD ["pnpm", "--filter", "@crm/api", "test"]

FROM build AS production
RUN pnpm prune --prod

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=production /app/node_modules ./node_modules
COPY --from=production /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=production /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=production /app/apps/api/package.json ./apps/api/package.json
COPY --from=production /tmp/api-dist ./apps/api/dist
COPY --from=production /tmp/shared-dist ./packages/shared/dist
COPY --from=production /tmp/shared-package.json ./packages/shared/package.json
COPY --from=production /tmp/api-migrations ./apps/api/migrations
COPY --from=production /tmp/migrate-mongo-config.js ./apps/api/migrate-mongo-config.js
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/server.js"]
