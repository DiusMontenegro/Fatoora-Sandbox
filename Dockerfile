# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS node-base
FROM ghcr.io/astral-sh/uv:0.13.10@sha256:a3ea1357342c1a4bf9a0c53a3deb1b55379aefa037338d8113d5771efa01774f AS uv

FROM node-base AS web-build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN --mount=type=cache,target=/app/.next/cache npm run build && mkdir -p public

# Create the venv at its final absolute path with the runtime's interpreter.
FROM python:3.12-alpine3.25@sha256:3ed2b2d6f92e4b4fce1ae0ea0e6759f05799626387ec288962e947565ab7d3dc AS runtime
WORKDIR /app
# Alpine 3.25 security floors for CVE-2026-124747 and CVE-2026-119586.
RUN apk add --no-cache libstdc++ 'busybox>=1.38.0-r12' 'sqlite-libs>=3.54.1-r1'
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=10000
COPY --from=node-base /usr/local/bin/node /usr/local/bin/node
COPY python-workers/pyproject.toml python-workers/uv.lock ./python-workers/
RUN --mount=from=uv,source=/uv,target=/bin/uv \
    --mount=type=cache,target=/root/.cache/uv \
    UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy uv sync --project python-workers \
      --python /usr/local/bin/python3.12 --locked --no-dev --no-install-project
COPY python-workers/ ./python-workers/
COPY --from=web-build /app/.next/standalone ./
COPY --from=web-build /app/.next/static ./.next/static
COPY --from=web-build /app/public ./public
RUN mkdir -p .next/cache && chown 10001:10001 .next/cache
USER 10001:10001
EXPOSE 10000
# Docker normally populates HOSTNAME with the container ID, not a bind address.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 PORT=\"${PORT:-10000}\" exec node server.js"]
