# Built by the Home Assistant Supervisor on the device (Raspberry Pi: aarch64), from the folder
# scripts/package_ha_app.py prepares: this file, config.yaml, run.sh and the source in src/.

FROM node:22-alpine AS web
RUN corepack enable
WORKDIR /repo
COPY src/package.json src/pnpm-lock.yaml src/pnpm-workspace.yaml ./
COPY src/apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @budget/web
COPY src/apps/web/ apps/web/
RUN pnpm --filter @budget/web build

FROM python:3.13-slim
RUN pip install --no-cache-dir "uv>=0.11,<0.12"
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    BUDGET_DATA_DIR=/data BUDGET_STATIC_DIR=/app/static \
    BUDGET_TRUSTED_CLIENT=172.30.32.2
WORKDIR /repo
COPY src/pyproject.toml src/uv.lock ./
COPY src/apps/api/pyproject.toml apps/api/
RUN uv sync --frozen --no-dev --no-install-workspace --package budget-api
COPY src/apps/api/ apps/api/
RUN uv sync --frozen --no-dev --package budget-api
COPY --from=web /repo/apps/web/dist /app/static
COPY run.sh /run.sh
RUN sed -i 's/\r$//' /run.sh && chmod +x /run.sh
WORKDIR /repo/apps/api
HEALTHCHECK CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8099/api/health')"
CMD ["/run.sh"]
