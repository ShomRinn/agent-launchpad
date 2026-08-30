# Frontend (Next.js Mini App).
#
# There was no frontend image at all — only the backend was containerised, so
# "deployment" meant `pnpm dev` behind a quick tunnel.

FROM node:20-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile

COPY . .

# BACKEND_URL is read at request time by next.config.mjs rewrites, not baked in.
RUN pnpm build

FROM node:20-alpine AS production
WORKDIR /app

# pnpm is used for the install only. Invoking it at RUNTIME makes corepack
# resolve a newer pnpm than this Node supports and the container dies with
# ERR_UNKNOWN_BUILTIN_MODULE — so the CMD calls the next binary directly.
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --prod --frozen-lockfile

COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.mjs ./next.config.mjs

RUN chown -R nodejs:nodejs /app
USER nodejs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/ || exit 1

CMD ["./node_modules/.bin/next", "start"]
