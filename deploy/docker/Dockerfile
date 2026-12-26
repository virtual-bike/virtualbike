FROM node:22-bookworm-slim AS build
WORKDIR /opt/virtualbike
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /opt/virtualbike
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY --from=build /opt/virtualbike/dist ./dist
COPY --from=build /opt/virtualbike/node_modules/ws ./node_modules/ws
COPY --from=build /opt/virtualbike/node_modules/fflate ./node_modules/fflate
COPY package.json LICENSE LICENSE-ART docs/credits.md ./
COPY src/race-config.ts src/race-course.ts src/ride.ts src/heart.ts src/localBle.ts src/load.ts src/world.ts src/geography.ts ./src/
COPY server/race-server.mjs server/races.mjs ./server/
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
USER node
CMD ["node","server/race-server.mjs"]
