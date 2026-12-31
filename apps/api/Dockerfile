# syntax=docker/dockerfile:1

# Builder: install runtime dependencies into /app/.venv using the lockfile.
# The uv binary is copied from its own pinned image — no extra installation step needed.
# uv sync --frozen --no-dev downloads each locked wheel from PyPI during the build.
FROM python:3.14-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /usr/local/bin/uv

WORKDIR /app

# UV_PYTHON_DOWNLOADS=never: use the base image's Python 3.14, never download one.
# UV_LINK_MODE=copy: copy files rather than hard-link (safe across layers and bind mounts).
# UV_PROJECT_ENVIRONMENT: install the venv at a fixed path instead of the default .venv.
ENV UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/app/.venv

COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev

# Runtime: a clean python:3.14-slim image with only the installed venv and app code.
# Using the same minor version as the builder ensures the venv's CPython ABI matches.
FROM python:3.14-slim AS runtime

# Non-root user (uid 10001) so the container does not run as root.
RUN useradd --uid 10001 --no-create-home --shell /sbin/nologin appuser

WORKDIR /app

COPY --from=builder /app/.venv /app/.venv
COPY app/ ./app/
COPY alembic/ ./alembic/
COPY alembic.ini ./
COPY certs/ ./certs/

# No bytecode cache: the non-root user cannot write it, so every health check
# (a new python every 30s) fails the writes and grows the kernel's reclaimable memory.
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1

USER appuser

# Health check uses Python stdlib: slim images have no curl.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/readyz')"

CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
