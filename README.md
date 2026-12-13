# Бюджет — household budget

A small self-hosted app for one household: track accounts, pay down debts, and plan savings.
Russian UI, EUR, two or more family members sharing one budget.

- **Backend:** Python 3.13, FastAPI, SQLAlchemy 2, Alembic, SQLite (`backend/`)
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, daisyUI 5, TanStack Query, react-i18next (`frontend/`)
- **Deploy:** one Docker image (amd64 for a PC, arm64 for a Raspberry Pi) that serves the API and the built UI on port 8000. Data lives in a single SQLite file in `/data`.

## Develop

Needs [uv](https://docs.astral.sh/uv/) and Node 22+.

```bash
# backend (http://localhost:8000, API docs at /docs)
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload

# frontend (http://localhost:5173, proxies /api to the backend)
cd frontend
npm install
npm run dev
```

On first open the app asks you to create the budget and the first user. Add your partner later under **Настройки → Участники бюджета**.

The dev database is `backend/data/budget.db`. Delete it to start over.

### Checks

```bash
cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check .
cd frontend && npm run build && npm run lint
```

### Database changes

Edit `backend/app/models.py`, then:

```bash
cd backend
uv run alembic revision --autogenerate -m "what changed"
uv run alembic upgrade head
```

## Run with Docker

```bash
cp .env.example .env        # then set BUDGET_SECRET_KEY to a long random value
docker compose up -d --build
```

Open http://localhost:8000 (or `http://<this-pc-ip>:8000` from a phone on the same Wi-Fi).
Back up by copying `./data/budget.db`.

For a Raspberry Pi, build an arm64 image: `docker buildx build --platform linux/arm64 -t budget-app .`
Packaging as a Home Assistant add-on is planned for step 4.

Admin commands inside the container: `docker compose exec budget budget --help`
(for example `budget reset-password igo`).

## Privacy

`statements/`, `data/` and `.env` are git-ignored: real bank statements and the database never go into the repo.
Tests use made-up data only.

## Roadmap

1. **Foundation** — data model, logins for the family, accounts, debts, Russian UI, Docker. ✅
2. **Imports and crosschecks** — Swedbank CSV and Revolut CSV import, duplicate detection, category rules, and matching transfers between own accounts (Swedbank → Revolut top-ups, Krājrīks round-ups) so they are not counted as spending.
3. **Debt payoff** — link loan payments from statements (principal and interest) to debts, snowball vs avalanche plans, payoff dates.
4. **Budgets, savings and phone access** — monthly category budgets, savings goals, Home Assistant add-on.
