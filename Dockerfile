FROM docker.io/oven/bun:1.2 AS build

WORKDIR /app

COPY package.json bun.lock ./
COPY server/package.json ./server/package.json
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM docker.io/library/caddy:2-alpine

COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 8088 8089
