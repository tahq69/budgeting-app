# One small image with the API and the React UI, built from the repo root:
#   docker build -f docker/Dockerfile -t budget-app .
# For a Raspberry Pi (arm64):
#   docker buildx build --platform linux/arm64 -f docker/Dockerfile -t budget-app .

FROM node:22-alpine AS web
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @budget/web
COPY apps/web/ apps/web/
RUN pnpm --filter @budget/web build

FROM python:3.13-slim AS app
RUN pip install --no-cache-dir "uv>=0.11,<0.12"
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    BUDGET_DATA_DIR=/data BUDGET_STATIC_DIR=/app/static
WORKDIR /repo
COPY pyproject.toml uv.lock ./
COPY apps/api/pyproject.toml apps/api/
RUN uv sync --frozen --no-dev --no-install-workspace --package budget-api
COPY apps/api/ apps/api/
RUN uv sync --frozen --no-dev --package budget-api
COPY --from=web /repo/apps/web/dist /app/static
RUN useradd --system --uid 1000 budget && mkdir -p /data && chown budget /data
USER budget
WORKDIR /repo/apps/api
VOLUME /data
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers"]
