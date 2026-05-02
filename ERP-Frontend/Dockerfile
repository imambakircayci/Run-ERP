# syntax=docker/dockerfile:1.12
# Güncelleme: `docker compose build --pull frontend` (BuildKit: DOCKER_BUILDKIT=1)
# Node 24 LTS (Alpine) — Next.js / React
FROM node:24-alpine AS base

LABEL org.opencontainers.image.title="run-erp-frontend" \
      org.opencontainers.image.description="Run ERP Next.js"

ENV NEXT_TELEMETRY_DISABLED=1

# ── Dependencies ────────────────────────────────────
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json ./
# BuildKit cache mount bazı ortamlarda overlay I/O hatalarına yol açabiliyor; düz npm ci daha kararlı.
RUN npm ci

# ── Build ───────────────────────────────────────────
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Boş bırakılabilir: tarayıcı göreli /api ile çalışır (rewrite → backend).
ARG NEXT_PUBLIC_API_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Build sırasında rewrite hedefi (Compose’ta backend:8000).
ARG API_PROXY_TARGET=http://127.0.0.1:8000
ENV API_PROXY_TARGET=$API_PROXY_TARGET
ENV NODE_ENV=production

RUN npm run build

# ── Runner ──────────────────────────────────────────
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
# SSR / sunucu tarafı istekleri (Docker ağı)
ENV API_SERVER_INTERNAL_URL=http://backend:8000

RUN apk add --no-cache curl

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]