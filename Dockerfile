# ==============================================================================
# DeskPilot AI — Multi-Stage Enterprise Production Container
# ==============================================================================

# STAGE 1: Builder
FROM node:22-alpine AS builder

WORKDIR /app

# Install system build dependencies
RUN apk add --no-cache python3 make g++

# Copy root manifests & workspaces structure
COPY package.json package-lock.json ./
COPY packages/ ./packages/
COPY agents/ ./agents/
COPY apps/ ./apps/
COPY tsconfig.base.json ./

# Install all dependencies across monorepo workspaces
RUN npm ci

# Compile all TypeScript workspaces
RUN npm run build

# STAGE 2: Production API Runner
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0

# Install curl for healthcheck probe
RUN apk add --no-cache curl

# Security: Run as unprivileged user
USER node

# Copy root packages and package files
COPY --chown=node:node --from=builder /app/package.json /app/package-lock.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/packages ./packages
COPY --chown=node:node --from=builder /app/agents ./agents
COPY --chown=node:node --from=builder /app/apps/api ./apps/api

# Create persistent state directory with appropriate permissions
VOLUME ["/app/apps/api/data"]

EXPOSE 4000

# Docker healthcheck querying the low-overhead liveness probe
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:4000/api/v1/health/liveness || exit 1

CMD ["node", "apps/api/dist/index.js"]
