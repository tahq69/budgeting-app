# AGENTS.md

Guide for AI coding agents (and humans) working in this repository. Read it before changing code.

## What this is

A self-hosted household budget app for one family (two adults sharing one budget). Priorities, in
order: **pay off debts**, understand spending, then plan savings. UI is **Russian** with an
**English** option, currency is **EUR**, users live in Latvia (banks: **Swedbank**, **Revolut**). It runs on the owner's
PC or a Raspberry Pi (Home Assistant) and is opened from phones on the home network.

## Repository layout (monorepo)

```
apps/
  api/                 FastAPI backend (Python 3.13, uv)
    app/
      main.py          app factory, routers, serves the built UI
      models.py        SQLAlchemy 2 models (single source of truth for the schema)
      schemas.py       Pydantic request/response models
      routers/         HTTP endpoints, thin: validate, call services, commit
      services/        business logic: imports, transfer matching, rules
      importers/       bank statement parsers (pure functions, no DB)
      seed.py          default categories + category rules, versioned (DEFAULTS_VERSION)
    migrations/        Alembic migrations (SQLite, batch mode)
    tests/             pytest; tests/fixtures holds FAKE statements only
  web/                 React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui
    src/
      components/ui/   shadcn/ui components (generated; see "UI rules")
      components/      app components built from shadcn (CategorySelect, MoneyInput, ...)
      pages/           one file per screen; pages/settings/* are the settings sub-pages
      locales/*.json   every user-visible string (ru.json, en.json)
      i18n.ts          i18next setup, language list, saved language
      api.ts           typed fetch client + API types
      queries.ts       shared TanStack Query hooks
      format.ts        money/date formatting in the UI language's locale (ru-RU / en-GB, EUR)
packages/              shared code when there is some (pnpm workspace)
docker/Dockerfile      one image: API + built UI on :8000
deploy/home-assistant/ Home Assistant app template (config.yaml, Dockerfile, run.sh, DOCS.md)
scripts/package_ha_app.py  `pnpm ha:package`: builds dist/ha-app/budget from the template + sources
```

Root tooling: pnpm workspaces + Turborepo (`turbo.json`) run tasks across apps; a uv workspace
(`pyproject.toml`, `uv.lock`, root `.venv`) holds the Python apps; ruff config lives in the root
`pyproject.toml`. Each app has a `package.json` so Turborepo can run Python tasks too.

## Commands

Run from the repo root unless noted. Needs Node 22+ with pnpm (`corepack enable`) and `uv`.

| Task | Command |
| --- | --- |
| Install everything | `pnpm install && uv sync` |
| Run API (:8000) + UI (:5173) | `pnpm dev` |
| Lint + test + build all | `pnpm check` |
| API tests only | `pnpm --filter @budget/api test` (or `cd apps/api && uv run pytest`) |
| API format | `pnpm --filter @budget/api format` |
| Web build / lint | `pnpm --filter @budget/web build` / `pnpm --filter @budget/web lint` |
| Apply migrations | `pnpm db:migrate` |
| New migration | `pnpm --filter @budget/api db:revision "what changed"` |
| Docker image | `pnpm docker:build` |

VS Code tasks and launch configs in `.vscode/` wrap the same commands.
Always run `pnpm check` before you consider a change done.

## Backend rules

- **Money is integer cents** (`amount_cents`, `fee_cents`). Negative = money out. Never floats.
  Account balance = `opening_balance_cents + sum(amount_cents - fee_cents)`.
- **Everything is scoped to a household.** Every query filters by `household_id` of the current
  user; look objects up and return 404 if they belong to another household. Use `CurrentUser`
  and `DbSession` from `app/deps.py`.
- Routers stay thin; put logic in `services/`. Parsers in `importers/` must not touch the DB.
- **Schema changes:** edit `models.py`, then autogenerate a migration and read it. New NOT NULL
  columns need a `server_default` (SQLite batch mode rebuilds tables with existing rows).
  Migrations run automatically on start, so they must work on a real database with data.
- **Defaults** (categories, rules) are versioned per household (`Household.defaults_version`,
  `seed.DEFAULTS_VERSION`). To ship new defaults, add them and bump `DEFAULTS_VERSION`; never
  re-create defaults a user deleted.
- Auth is a signed session cookie (Starlette `SessionMiddleware`), passwords hashed with bcrypt.

### Domain model you must keep consistent

- **Transfer**: money moving between the family's own accounts. A `Transfer` row with two legs
  (e.g. Swedbank card payment `Revolut**…` −400 ↔ Revolut `Apple Pay deposit` +400) or one leg
  (to an untracked own account: Krājrīks round-ups, Revolut investment account). Transfers are
  **never** income or spending in reports.
- **Debt payoff plan** (`services/payoff.py`, `GET/PUT /api/debts/plan`, `components/PayoffPlan.tsx`):
  month-by-month simulation of all open debts from their *estimated* balance (`as of` balance minus
  linked `loan_principal` rows booked after that date; also `DebtOut.estimated_balance_cents`).
  Interest = rate/12 of the balance; every debt gets its minimum; snowball/avalanche keep paying
  the same total (minimums + `households.payoff_extra_cents`), so freed minimums roll over to the
  target (smallest balance / highest rate first, re-ranked monthly). "minimum" pays the minimums
  plus the extra on one debt (`households.payoff_extra_debt_id`, default the highest rate; then
  the next by rate) without roll-over. "baseline" (not selectable) is minimums only, no extra:
  every comparison ("saves", "N earlier", the dashed line) is against it. Over 600 months =
  "never" (`months: null`). `?extra_cents=` / `?extra_debt_id=` preview without saving; PUT saves
  extra + strategy + `extra_debt_id` (`households.payoff_*`); the response's `extra_debt_id` is
  the debt actually used.
  Each plan also returns monthly `payments` and `interest`; the UI sums them per year to
  compare the chosen plan with the baseline (the bank schedule) in a chart and table.
- **Repayment schedules** (`debt_schedule`, `importers/loan_schedule.py`, `POST/GET/DELETE
  /api/debts/{id}/schedule` with `{text, columns?}`, `POST /api/debts/{id}/schedule/preview`,
  `components/DebtScheduleDialog.tsx` + `ScheduleColumnsStep.tsx`): the lender's plan (loan or
  leasing) pasted or read from a .txt file. Rows are lines with a date; cells after it are split
  by tab/`;`, else 2+ spaces, else by amounts (two decimals, thousands may be a space, so PDF
  copies with single spaces work). The preview returns the cells and `guess_columns`; the user
  picks each column's role (balance, principal, interest, fee — any number, e.g. contract fee and
  VAT — total, ignore) and the import sends `columns` (omitted = the guess). Principal may come
  from total − interest − fees, the balance from the remaining principal; rows that pay nothing
  are dropped. Fees are stored in `debt_schedule.fee_cents`: they count in the forecast and the
  Recurring page's instalment, not in the payoff simulation or `minimum_payment_cents`.
  Import replaces the schedule and sets the debt's balance (first row, as of the day before),
  payment day, rate (first year's interest / balance) and payment (next instalment). The payoff
  simulation then uses each month's scheduled principal + interest scaled by actual/scheduled
  balance, so "minimum" reproduces the bank's schedule exactly and extra payments cut interest.
- **Recurring payments** (`services/recurring.py`, `GET /api/recurring?month=`, `PUT
  /api/recurring/override`, `pages/Recurring.tsx`): detected, not stored. Outgoing rows (not
  mirrors, not inside pots) grouped by `payment_key` (counterparty + description without
  digit-bearing tokens; loans by contract number), one payment per group per day; recurring when
  ≥3 payments and ≥75% of gaps fit weekly/monthly/quarterly (a skipped period counts). Active while
  the last payment is under two periods old. `month_status` steps from the last payment to the
  month's expected dates and matches payments within the cadence tolerance → paid/due/overdue.
  A loan with a bank schedule uses that month's instalment. Overrides (rename, hide) are keyed by
  the group key in `recurring_overrides`.
- **Cash-flow forecast** (`services/forecast.py`, `GET /api/forecast?days=` 7–120,
  `components/ForecastCard.tsx` on the Dashboard): balances of the spendable accounts
  (checking, card, cash; not archived) plus what is expected after each account's last imported
  row minus the cadence tolerance: active, not hidden recurring payments stepped from their last
  payment (a loan with a bank schedule uses its instalments), salary from
  `recurring.detect(direction="in")` (incoming non-transfer rows in the «Зарплата» category or
  its sub-categories, one group per account, key `in:salary:<account id>`; the payer's name is
  ignored because banks spell employers differently from month to month),
  and recurring transfers (to another spendable account they move money, `to_account_id`, and
  leave the total alone). Dates already past and not covered by a payment are `late` and land
  on today. Payday = next date of the largest income group after today; `free_cents` = balance +
  events up to the day before payday (or the month's end without income). Irregular spending is
  not forecast.
- **Savings pots**: accounts of type `savings` / `investment` without statements of their own
  (pension 3rd pillar, a child's savings). A transfer rule with `target_account_id` (or a manual
  "transfer to savings" in Operations) adds a **mirror leg** there: a transaction with
  `hint="mirror"`, the opposite amount, `external_id="mirror:<source id>"`, in the same Transfer.
  Mirrors are read-only (PATCH → 409), deleted when the source is unmarked or its import is
  undone (`services/savings.py: drop_lonely_mirrors`), and `POST /api/rules/apply` back-fills
  them for one-leg transfers marked before the rule had a target. `GET /api/reports/savings`
  gives balance and paid in / taken out per year; `GET /api/reports/savings/year` adds income
  and pot payments per month for the Savings page (share of income = paid in / income). When that account's own statement is imported later,
  `matching.complete_one_sided_transfers` makes the real row the second leg and deletes the
  mirror (and undoing that import brings the mirror back), so nothing is counted twice. The
  same step completes one-sided rule/manual transfers when the other account's row arrives,
  merging two one-sided transfers when both statements' rows were marked by a rule (Krājrīks
  round-ups); identical text breaks ties between equal amounts on one day. It runs after every
  import and in "Apply rules" (which also re-runs `match_transfers`).
  "Transfer to savings" also works on a row that is already a one-sided transfer (e.g. a pension
  fund payment marked by the built-in "ieguldījums fondā" rule): PATCH adds the mirror (409
  `transfer_has_other_side` if the transfer already has a real second leg). Its remembered rule
  uses `routers/transactions.py: rule_pattern`, which for transfers takes the longest
  digit-free chunk of the description (contract numbers differ per payment) instead of the
  counterparty, then back-fills matching one-sided transfers.
  `TransactionOut.other_account_id` (filled by `routers/transactions.py: with_other_side`) names
  the other side's account, so Operations shows "To savings: <pot>" / "Transfer → <account>"
  badges; `kind=savings` lists transfers touching a pot (only the non-pot side unless an
  account is filtered).
- **Defaults are versioned**: bump `DEFAULTS_VERSION` and list new built-in categories / rule
  patterns in `CATEGORIES_ADDED_IN` / `RULES_ADDED_IN`, so older households get exactly those once
  (a default the user deleted is never re-added).
- **Loan payments**: Swedbank rows `Aizdevuma pamatsumma: <ref>` (principal) and
  `Uzkrātie procenti: <ref>` (interest) are parsed with `hint` = `loan_principal` /
  `loan_interest` and `reference`, then linked to the `Debt` whose `reference` matches.
  Principal is debt repayment (not spending); interest is spending in «Проценты по долгам».
- **Category rules**: case-insensitive "contains" (or "equals") on counterparty + description.
  Lowest `priority` wins (user rules 0, built-in 100), then lowest id. A category picked by hand
  sets `category_locked`; rules never overwrite it. Imports only fill empty categories;
  "Apply rules" (`POST /api/rules/apply`) re-evaluates every unlocked transaction, so a new user
  rule replaces a category an older or built-in rule set.
- **Import pipeline** (`services/imports.py`): parse → skip duplicates by `(account_id,
  external_id)` → set opening balance on first import → link debt payments → match transfers
  → apply rules → compare with the statement's closing balance.

### Statement formats

- **Swedbank CSV**: `;`-separated, UTF-8 BOM (fallback cp1257), decimal comma, `D`/`K` sign
  column, header language varies so columns are read by position. Row types 10/86 are
  opening/closing balance, 82 turnover, 20 transactions. The archive code is NOT unique
  (principal + interest share it), so `external_id` = archive code + row hash.
- **Revolut CSV**: `,`-separated; only `State=COMPLETED` rows count; `Fee` is separate and
  balance = previous + Amount − Fee. No row id: `external_id` is a hash of the row.
- **Swedbank Life Insurance XLS** (investment policy, e.g. child savings; `importers/swedbank_life.py`,
  read with `xlrd`): one row per fund per event. Only rows with a "Līguma naudas plūsma" (contract
  cash flow) become transactions: "Iemaksa" (pairs with the bank's "Apdrošināšanas maksājums" via
  `match_transfers`) and the summary fee rows (insurance → Страхование, admin/guarantee → bank
  fees, by default rules added in defaults v4). Per-fund rows are skipped and kept in `raw.funds`.
  The account balance is therefore cash paid in minus fees, not the funds' market value.
- When adding a bank: new module in `importers/` with `looks_like()` + `parse()`, register it
  in `importers/detect.py` (`BINARY_PARSERS` for .xls, sniffed by the OLE header), add a fake fixture and tests that check the balance reconciles.

### Home Assistant, ingress and backups

- The HA app is served through ingress under a per-install path prefix. The server reads it
  from `X-Forwarded-Prefix` (else `X-Ingress-Path`), validates it, and rewrites
  `<base href="/" />` in `index.html`; Vite builds with `base: './'`. So **the web app must use
  relative URLs only**: `fetch('api/...')`, links `api/backups/...`, router basename from
  `document.baseURI`. Never write a leading `/` in a URL or asset path.
- `BUDGET_TRUSTED_CLIENT` (set to HA's ingress proxy `172.30.32.2` in the HA image) makes
  `TrustedClientMiddleware` refuse every other client except localhost. HA must stay reachable
  only on the home network (user decision): never add remote access, ports or auto sign-in.
- The session secret falls back to a random `data/secret_key` created on first start.
- Backups: `services/backup.py` (sqlite backup API → `data/backups/budget-YYYYMMDD-HHMMSS-<reason>.db`,
  rotation, validation, restore with a `pre-restore` copy, then `alembic upgrade head`).
  A background task makes one `auto` snapshot per day. HA's `backup_pre` runs
  `budget backup --reason ha`, which also checkpoints the WAL.

## Frontend rules

- **UI components come from shadcn/ui** (`apps/web/src/components/ui`, style new-york, base
  colour neutral, config in `apps/web/components.json`). Do not hand-roll buttons, inputs,
  dialogs, tables, etc. If a component is missing, add it with the CLI from `apps/web`:
  `pnpm dlx shadcn@latest add <component>`. Don't edit files in `components/ui` except to fix
  imports; compose them in `components/` instead. They are excluded from oxlint.
- No daisyUI or other component kits. Style with Tailwind utilities and the theme tokens in
  `src/index.css` (`bg-background`, `text-muted-foreground`, ...). App-specific tokens:
  `text-positive` / `text-negative` for money in/out, `warning` for "needs attention".
- Categories are picked with `CategorySelect`, a shadcn Combobox (Popover + Command, `cmdk`)
  with a substring search filter; never a plain select for categories. Short pickers (accounts,
  kinds) use `NativeSelect` so phones get the native picker.
  Month selection uses `MonthField` (Popover + the third-party shadcn `MonthPicker` from
  github.com/gr3enk/shadcn-ui-monthpicker, value `YYYY-MM`), never `<input type="month">`.
  Confirmations use `ConfirmDialog` (AlertDialog), never `window.confirm`. Notifications use
  `toast` from `sonner`.
- **All user-visible text goes through i18next** (`t('...')`). Add every key to both
  `locales/ru.json` and `locales/en.json`. Russian plurals need `_one`, `_few`, `_many`, `_other`;
  English needs `_one`, `_other`. The language (ru default, en) is saved in localStorage
  (`budget-lang`) and switched from `PreferencesMenu`; the app remounts on change.
- API error messages are translated on the server: add them to `MESSAGES` in
  `apps/api/app/i18n.py` and raise with `tr("key")`. The web client sends `Accept-Language`.
  Categories have two names, `name_ru` and `name_en`, both required; show them with
  `categoryName()` / `categoryLabel()` from `queries.ts`. Seeds and default rules match on
  `name_ru`.
- Theme: `ThemeProvider` (`components/theme-provider.tsx`) toggles the `dark` class on `<html>`
  (light / dark / system, saved as `budget-theme`); `index.html` applies it before React loads.
  Use theme tokens, never fixed colours, so both themes work.
- Layout: the sidebar is `collapsible="icon"`; the header's `SidebarTrigger` (or Ctrl/Cmd+B)
  collapses it, and the state is kept in the `sidebar_state` cookie. Give every top-level
  `SidebarMenuButton` a `tooltip` so it is labelled when collapsed.
- Charts use the shadcn `ChartContainer` (Recharts) and the categorical `--series-1..8` colours
  in `index.css` (validated palette, light and dark), assigned in a fixed order by entity, never
  cycled. One y-axis per chart; give each chart a table view (see the Savings page).
- Format money with `formatMoney(cents)` and dates with `formatDate` / `formatShortDate` /
  `dateFormatter(...)`; never build `Intl` formatters with a fixed locale.
- Server state goes through TanStack Query; invalidate the affected query keys after mutations
  (`accounts`, `transactions`, `summary`, `categories`, `rules`, `debts`, `imports`).
- Imports use the `@/` alias for `src/` (shadcn convention) or relative paths within a feature.
- Page content is left-aligned next to the sidebar (max-w-6xl, never mx-auto centred).
- Every screen must work at phone width (≈390px): the sidebar becomes a sheet behind the
  header's menu button.

## Privacy and data

- Real bank statements live in `statements/` and the database in `data/` /
  `apps/api/data/`. Both are git-ignored and must never be committed, logged, or copied into
  tests or docs. Test fixtures must be made up (fake names, IBANs, amounts).
- Don't print personal data from statements in commit messages, PRs or issue text.

## Working conventions

- Keep commits focused; describe the user-visible change.
- Add or update tests with every backend behaviour change (`apps/api/tests`).
- After UI changes, check the screen at desktop and phone widths.
- Update this file and `README.md` when you change structure, commands or conventions.

## Roadmap

1. Foundation ✅  2. Statement imports, rules, transfer matching ✅
3. Debt payoff plans ✅ (snowball / avalanche / minimum-only, extra per month, payoff dates)
4. Savings pots fed by transfer rules ✅; recurring payments ✅; Home Assistant app + backups ✅.
   Still to do: savings goals. Monthly category budgets are not wanted (user decision).
