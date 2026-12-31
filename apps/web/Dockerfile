# syntax=docker/dockerfile:1

# ── deps stage ───────────────────────────────────────────────────────────────
# Install pnpm dependencies from the lockfile.
# Separated from the build stage so that docker layer caching skips reinstall
# when only source files change.
FROM node:26-slim AS deps

# corepack was removed from Node.js 25+; install it via npm, then activate pnpm.
# corepack@0.37.0 is the current release as of the base image pull (2026-12-22).
RUN npm install -g corepack@0.37.0 --silent \
    && corepack enable \
    && corepack prepare pnpm@12.29.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ── build stage ──────────────────────────────────────────────────────────────
FROM deps AS build

# NEXT_OUTPUT=standalone: opt-in to standalone bundle output (see next.config.ts).
# NEXT_TELEMETRY_DISABLED=1: suppress telemetry during build to avoid network calls.
ENV NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1

COPY . .
RUN pnpm build

# ── runner stage ─────────────────────────────────────────────────────────────
# Minimal runtime image: only the standalone bundle and compiled static assets.
FROM node:26-slim AS runner

WORKDIR /app

# Copy the standalone server and its bundled node_modules from the build stage.
COPY --from=build /app/.next/standalone ./
# Copy the hashed static assets; not included in the standalone directory itself.
COPY --from=build /app/.next/static ./.next/static
# Copy the files served as they are (the default share image); not in standalone either.
COPY --from=build /app/public ./public

# Non-root user (uid 10001): no named user entry needed in /etc/passwd.
USER 10001

EXPOSE 3000

# HOSTNAME=0.0.0.0: listen on all interfaces inside the container.
# PORT=3000: port the Next.js standalone server binds to.
# NODE_ENV=production: enables production mode (Secure cookies, etc.)
ENV HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NODE_ENV=production

CMD ["node", "server.js"]
