FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS base
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit && rm -rf /root/.npm
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm run build:server
RUN npm prune --omit=dev --ignore-scripts --no-audit

FROM base AS runtime
ENV NODE_ENV=production
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/dist/server.js ./dist/server.js
COPY --from=build /app/dist/telemetry.js ./dist/telemetry.js
EXPOSE 8080
USER 1000:1000
CMD ["node", "--import", "./dist/telemetry.js", "dist/server.js"]
