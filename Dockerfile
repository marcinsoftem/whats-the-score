# syntax=docker/dockerfile:1

# ---- deps: install node_modules (better-sqlite3 needs a toolchain if no prebuilt binary matches)
FROM node:22-alpine AS deps
RUN apk add --no-cache python3 make g++
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- build: compile the Next.js standalone server
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Wersja z tagu gita (deploy.sh) — wkompilowana w bundle klienta, widoczna w Ustawienia → O aplikacji.
ARG APP_VERSION=""
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_VERSION=$APP_VERSION
RUN npm run build

# ---- runtime: minimal image with only the standalone output
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    WTS_DATA_DIR=/data

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Reset danych (docker exec -it whats-the-score node scripts/reset-data.mts) — skrypt i moduły bazy, które importuje.
COPY --from=build --chown=node:node /app/scripts/reset-data.mts ./scripts/
COPY --from=build --chown=node:node /app/src/lib/config.ts ./src/lib/
COPY --from=build --chown=node:node /app/src/lib/db/backup.ts /app/src/lib/db/migrations.ts /app/src/lib/db/seed.ts ./src/lib/db/
# bcryptjs jest wkompilowany w bundle serwera, więc standalone nie ma go w node_modules — skrypt potrzebuje pakietu
# (bez zależności). better-sqlite3 jest w standalone (moduł natywny, zewnętrzny dla bundla).
COPY --from=deps --chown=node:node /app/node_modules/bcryptjs ./node_modules/bcryptjs

# Baza i kopie w /data — katalog hosta zamontowany przez compose.yaml (WTS_DATA_DIR).
RUN mkdir -p /data && chown node:node /data
VOLUME /data

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
