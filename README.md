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

For a Raspberry Pi: `docker buildx build --platform linux/arm64 -f docker/Dockerfile -t budget-app .`

## Run inside Home Assistant (phone access at home)

The app can run as a local Home Assistant app (formerly "add-on") and opens from the HA sidebar,
in a browser or the HA phone app on the home Wi-Fi. It uses HA's ingress, so no extra port is
opened and nothing becomes reachable from the internet. Everyone still signs in with the
budget app's own login.

1. Enable the Samba share (or SSH) app in Home Assistant so the `addons` folder is reachable.
2. On the PC: `pnpm ha:package --to \\homeassistant.local\addons\budget`
   (or run `pnpm ha:package` and copy `dist/ha-app/budget` into the `addons` share yourself).
3. In HA: Settings → Apps → App store → ⋮ → Check for updates → "Local apps" → **Бюджет** →
   Install → Start. Turn on "Show in sidebar".
4. Open **Бюджет** from the sidebar and create the first user, or move your PC data over:
   on the PC, Settings → Резервные копии → download a backup; in HA, the same page →
   «Восстановить из файла».

To update, run step 2 again (the version is a timestamp) and press Update in HA. The image is
built on the HA machine, so the first install takes a few minutes on a Raspberry Pi.
Template files: `deploy/home-assistant/` (`config.yaml`, `Dockerfile`, `run.sh`, `DOCS.md`).

## Backups

- The app takes a snapshot of the database once a day (`data/backups/`, kept: 14 daily and
  12 monthly). Settings → Резервные копии lists them, makes one on demand, downloads them and
  restores from a snapshot or an uploaded file (a safety copy is taken before every restore).
- Inside Home Assistant the app's data is part of HA backups; HA asks the app to make a
  consistent snapshot first (`budget backup --reason ha`).
- From a shell: `budget backup` (or `docker compose exec budget budget backup`).
- Turn the daily snapshots off with `BUDGET_BACKUP_SCHEDULE=false`; change retention with
  `BUDGET_BACKUP_KEEP_DAILY` / `BUDGET_BACKUP_KEEP_MONTHLY`.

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
3. **Debt payoff** — link loan payments from statements (principal and interest) to debts, snowball vs avalanche plans, payoff dates, bank schedule import. ✅
4. **Savings and phone access** — savings pots ✅, recurring payments ✅, Home Assistant app + backups ✅, savings goals (next).
