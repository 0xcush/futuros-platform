# Futuros — static SPA build, served by Caddy.
# Two-stage: build with Bun, then ship a tiny Caddy image with the dist/ folder.
# Caddy handles SPA fallback (`try_files`) so TanStack Router routes resolve.

FROM oven/bun:1.3 AS build
WORKDIR /app

# Install deps separately so they're cached when only source changes.
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile

# Copy the rest of the project and build.
COPY . .

RUN bun run build

# ─── Runtime ──────────────────────────────────────────────────────────────
FROM caddy:2-alpine
COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

# Railway sets $PORT at runtime; Caddyfile reads it.
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
