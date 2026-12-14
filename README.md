# Budget — a self-hosted household budget

> Working on the code (or pointing an AI agent at it)? Start with [AGENTS.md](AGENTS.md).

A small self-hosted app for one household: import bank statements, pay down debts and plan
savings. Two or more family members share one budget, each with their own login.
The interface is in Russian and English (switchable), amounts are in EUR.

![Overview](docs/screenshots/dashboard.png)

## Features

- **Statement imports** from Swedbank (CSV, savings account CSV, Life Insurance XLS) and Revolut
  (CSV), with duplicate detection, category rules and a balance check against the statement.
- **Transfers between your own accounts** are paired automatically (bank → Revolut top-ups,
  round-ups into savings), so they are never counted as spending.
- **Debt payoff plans**: snowball, avalanche or minimum payments only, an extra amount per month,
  the debt-free date and the interest saved. A bank's loan repayment schedule can be imported.
- **Savings pots**: how much of your income goes into each savings or investment account.
- **Cash-flow forecast**: how much is left until payday once the regular bills, loans and
  transfers go out, and a warning before an account would go below zero.
- **Recurring payments** detected from statements: what is already paid this month and what is
  still to come.
- **Backups**: a daily database snapshot, plus download and restore from the settings.
- Works on phones, light and dark theme.

| Debts and payoff plan | Savings |
| --- | --- |
| ![Debts](docs/screenshots/debts.png) | ![Savings](docs/screenshots/savings.png) |
| **Transactions** | **Recurring payments** |
| ![Transactions](docs/screenshots/transactions.png) | ![Recurring payments](docs/screenshots/recurring.png) |

<img src="docs/screenshots/phone-dashboard.png" alt="Overview on a phone" width="260">

The screenshots show made-up demo data.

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
**Settings → Budget members**. The dev database is `apps/api/data/budget.db`; delete it to start over.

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

## Run inside Home Assistant (optional)

The app can also run as a local Home Assistant app (formerly "add-on") behind HA's ingress, so it
opens from the HA sidebar on the home network without opening a port. Everyone still signs in
with the budget app's own login.

1. Make the HA `addons` folder reachable from the PC (for example with the Samba share app).
2. Run `pnpm ha:package --to \\homeassistant.local\addons\budget`
   (or run `pnpm ha:package` and copy `dist/ha-app/budget` into the `addons` share yourself).
3. In HA: Settings → Apps → App store → ⋮ → Check for updates → Local apps → the budget app →
   Install → Start, and turn on "Show in sidebar".
4. To move existing data: download a backup on the PC (Settings → Backups) and use
   "Restore from a file" on the same page inside HA.

Run step 2 again to update (the version is a timestamp). Template files live in
`deploy/home-assistant/`.

## Backups

- The app takes a snapshot of the database once a day (`data/backups/`, kept: 14 daily and
  12 monthly). Settings → Backups lists them, makes one on demand, downloads them and
  restores from a snapshot or an uploaded file (a safety copy is taken before every restore).
- Inside Home Assistant the app's data is part of HA backups; HA asks the app to make a
  consistent snapshot first (`budget backup --reason ha`).
- From a shell: `budget backup` (or `docker compose exec budget budget backup`).
- Turn the daily snapshots off with `BUDGET_BACKUP_SCHEDULE=false`; change retention with
  `BUDGET_BACKUP_KEEP_DAILY` / `BUDGET_BACKUP_KEEP_MONTHLY`.

Admin commands inside the container: `docker compose exec budget budget --help`
(for example `budget reset-password igo`).

## Importing statements

- **Swedbank:** internet bank → Account statement (Konta izraksts) → choose the period → export **CSV**.
- **Revolut:** app → account → Statement → **Excel/CSV**.

Upload them under **Import**. Re-importing an overlapping period is safe: rows already loaded are skipped.
After each import the app pairs transfers between your accounts, links loan payments to debts by
contract number, applies category rules, and checks the balance against the statement.
Parsers live in `apps/api/app/importers/`; built-in rules in `apps/api/app/seed.py`.

## Privacy

`statements/`, `data/` and `.env` are git-ignored: real bank statements and the database never go into the repo.
Tests use made-up data only.

## Roadmap

1. **Foundation** — data model, logins for the family, accounts, debts, Russian and English UI, Docker. ✅
2. **Imports and crosschecks** — Swedbank CSV and Revolut CSV import, duplicate detection, category rules, and matching transfers between own accounts (Swedbank → Revolut top-ups, Krājrīks round-ups) so they are not counted as spending. ✅
3. **Debt payoff** — link loan payments from statements (principal and interest) to debts, snowball vs avalanche plans, payoff dates, bank schedule import. ✅
4. **Savings and phone access** — savings pots ✅, recurring payments ✅, backups ✅, savings goals (next).

## License

[MIT](LICENSE)
