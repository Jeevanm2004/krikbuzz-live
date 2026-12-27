# Multi-stage production build for Krikbuzz Live (Express 5 + ws + Vite React SPA)
FROM node:22-alpine AS builder
WORKDIR /app

# Install server and client dependencies using lockfiles
COPY server/package*.json ./server/
COPY client/package*.json ./client/
RUN npm ci --prefix server && npm ci --prefix client

# Copy source trees and build both server (tsc + schema.sql copy) and client (Vite dist)
COPY package*.json ./
COPY server/ ./server/
COPY client/ ./client/
RUN npm run build --prefix server && npm run build --prefix client

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Install production-only dependencies for the server
COPY server/package*.json ./server/
RUN npm ci --omit=dev --prefix server

# Copy compiled server (including dist/db/schema.sql) and built client SPA bundle
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

# Note: server/src/index.ts automatically runs idempotent runMigrations() and runSeed()
# on boot, and calls server.listen(config.port) (reads process.env.PORT, defaults to 4000,
# binding all interfaces).
USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const p=process.env.PORT||4000; fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/dist/index.js"]
