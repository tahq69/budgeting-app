# Бюджет — household budget

> Working on the code (or pointing an AI agent at it)? Start with [AGENTS.md](AGENTS.md).

A small self-hosted app for one household: track accounts, pay down debts, and plan savings.
Russian UI, EUR, two or more family members sharing one budget.

## Layout

```
apps/
  api/        FastAPI + SQLAlchemy 2 + Alembic + SQLite (Python, managed by uv)
  web/        React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui
packages/     shared code, when there is some (pnpm workspace)
docker/       Dockerfile: one image serving the API and the built UI on :8000
```

The root holds the workspace tooling: **pnpm workspaces** + **Turborepo** run tasks across apps,
and a **uv workspace** (`pyproject.toml`, `uv.lock`, one `.venv`) for the Python apps.
Each app has a `package.json`, so `turbo` can run Python tasks too.

## Develop

Needs Node 22+ with pnpm (`corepack enable`) and [uv](https://docs.astral.sh/uv/).

```bash
pnpm install
pnpm dev          # API on http://localhost:8000 (docs at /docs), UI on http://localhost:5173
```

On first open the app asks you to create the budget and the first user. Add your partner later under
**Настройки → Участники бюджета**. The dev database is `apps/api/data/budget.db`; delete it to start over.

In VS Code: **Ctrl+Shift+B** starts both apps, **Terminal → Run Task…** lists the rest,
and **F5 → Full stack** debugs the API with breakpoints and opens the UI in Chrome.

| Command | What it does |
| --- | --- |
| `pnpm check` | lint, test and build every app |
| `pnpm test` / `pnpm lint` / `pnpm build` | one task across all apps |
| `pnpm --filter @budget/api test` | one task in one app |
| `pnpm db:migrate` | apply database migrations |
| `pnpm --filter @budget/api db:revision "what changed"` | create a migration after editing `apps/api/app/models.py` |

## Run with Docker

```bash
cp .env.example .env        # then set BUDGET_SECRET_KEY to a long random value
pnpm docker:up              # = docker compose up -d --build
```

Open http://localhost:8000 (or `http://<this-pc-ip>:8000` from a phone on the same Wi-Fi).
Back up by copying `./data/budget.db`.

For a Raspberry Pi: `docker buildx build --platform linux/arm64 -f docker/Dockerfile -t budget-app .`
Packaging as a Home Assistant add-on is planned for step 4.

Admin commands inside the container: `docker compose exec budget budget --help`
(for example `budget reset-password igo`).

## Importing statements

- **Swedbank:** internet bank → Konta izraksts → choose period → export **CSV**.
- **Revolut:** app → account → Statement → **Excel/CSV**.

Upload under **Импорт**. Re-importing an overlapping period is safe: rows already loaded are skipped.
After each import the app pairs transfers between your accounts, links loan payments to debts by
contract number, applies category rules, and checks the balance against the statement.
Parsers live in `apps/api/app/importers/`; built-in rules in `apps/api/app/seed.py`.

## Privacy

`statements/`, `data/` and `.env` are git-ignored: real bank statements and the database never go into the repo.
Tests use made-up data only.

## Roadmap

1. **Foundation** — data model, logins for the family, accounts, debts, Russian UI, Docker. ✅
2. **Imports and crosschecks** — Swedbank CSV and Revolut CSV import, duplicate detection, category rules, and matching transfers between own accounts (Swedbank → Revolut top-ups, Krājrīks round-ups) so they are not counted as spending. ✅
3. **Debt payoff** — link loan payments from statements (principal and interest) to debts, snowball vs avalanche plans, payoff dates.
4. **Budgets, savings and phone access** — monthly category budgets, savings goals, Home Assistant add-on.
