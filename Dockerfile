# Node 24 gets security updates until April 2028. Without a smaller number each build takes the
# newest of them.
# Stage 1: Dependencies
FROM node:24-alpine AS deps
RUN apk add --no-cache libc6-compat

WORKDIR /app

# Ensure dev dependencies (Prisma CLI) are installed in build stages
ENV NODE_ENV=development
ENV NPM_CONFIG_PRODUCTION=false

# Prisma generate runs on postinstall; provide schema + a safe default DATABASE_URL for build
ARG DATABASE_URL="postgresql://postgres:postgres@localhost:5432/postgres"
ENV DATABASE_URL=${DATABASE_URL}

# Install dependencies based on the preferred package manager
COPY package.json package-lock.json* ./
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma.config.ts ./prisma.config.ts
RUN npm ci

# Stage 2: Builder
FROM node:24-alpine AS builder
WORKDIR /app

ARG DATABASE_URL="postgresql://postgres:postgres@localhost:5432/postgres"
ENV DATABASE_URL=${DATABASE_URL}

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma Client
RUN npx prisma generate

# Build Next.js application
# Disable telemetry during build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Stage 3: Runner
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create a non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy necessary files
COPY --from=builder /app/package.json ./package.json

# Copy Prisma files and generated client
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/.bin/prisma ./node_modules/.bin/prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts

# Copy the Next.js build output
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static/ ./.next/static/

# Set the correct permission for prerender cache
# `output: standalone` does NOT include public/ — Next.js documents copying it by
# hand, next to .next/static. This used to be an empty mkdir, which was harmless
# while public/ was empty and silently broke background push the day sw.js
# moved in: a service worker that 404s registers nothing, and nothing says so.
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
RUN mkdir -p .next/cache/images && chown -R nextjs:nodejs .next/cache

USER nextjs

# What compose and any orchestrator poll. busybox wget is in the alpine base.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
# Milliseconds, and longer than the two minutes of Caddy in front of it. Node closes a
# connection after five seconds without a request. When the next one is just on its way
# then, it is lost: a 502 that nobody can explain, for whatever is not a GET.
ENV KEEP_ALIVE_TIMEOUT=125000

# Start the Next.js server
CMD ["node", "server.js"]
