# Planned work

Features chosen after comparing the app with other budget apps (Actual Budget, Firefly III, Sure,
Monarch, Copilot, Lunch Money). Each section says what the user sees, what changes in the backend
and the UI, and what to test. Follow [AGENTS.md](../AGENTS.md) for every item: integer cents,
household scoping, i18n keys in `ru.json` and `en.json`, shadcn components, relative URLs, phone width.

Suggested order: 1 → 3 → 2 → 5 → 4 → 6. Items 1–3 reuse services that already exist and are
the cheapest; tags (4) need a schema change that the tax report (6) can then build on.

| # | Feature | Size | Schema change |
| --- | --- | --- | --- |
| 1 | Cash-flow forecast | M | no (maybe a setting) |
| 2 | Debt progress: actual vs plan | M | yes (plan snapshot) |
| 3 | Price changes in recurring payments | S | no |
| 4 | Tags | M | yes |
| 5 | Rule suggestions | S | yes (dismissed suggestions) |
| 6 | Latvian tax-refund report | M | yes (category/tag flag) |

---

## 1. Cash-flow forecast: "what's left until payday"

> **Status:** implemented on branch `feat/cash-flow-forecast` (Dashboard card, `GET /api/forecast`).
> Spendable = checking, card and cash accounts; payday = the largest regular income (no manual
> choice yet); household total with per-account low points. Not done: the discretionary
> daily-spend estimate.

**Goal.** Answer "how much can we still spend before the next salary?" and warn before an
account goes below zero.

**What the user sees**
- Dashboard card: "≈ €420 free until 10 Jan" (money in everyday accounts minus everything still
  expected to go out before the next income), with the next 3–5 expected payments listed.
- A forecast view (Dashboard section or its own page): a balance-per-day line chart for 30/60/90
  days with a table view, plus the list of expected events (date, name, amount, source:
  recurring / loan schedule / income). Days where an account would go below zero are marked
  with the `warning` token.

**Backend**
- New `services/forecast.py`, pure where possible:
  - Start: current balance per non-pot account (`opening_balance_cents + sum(amount - fee)`).
  - Expected outgoing: active groups from `recurring.detect()` stepped forward with
    `recurring.step()`; skip expected dates already matched by `month_status()` (paid).
    Use the group's last amount (or the median of the last 3).
  - Loans with a bank schedule: the instalment from `debt_schedule` (principal + interest),
    not the detected amount, as `recurring.py` already does for the month view.
  - Expected income: extend detection to **incoming** rows (salary, child benefit). Today
    `detect()` only looks at outgoing rows; add a `direction` parameter or a separate
    `detect_income()` with the same cadence logic. Transfers and mirrors stay excluded.
  - Payday = next expected date of the largest income group (allow overriding which group is
    "salary" via `recurring_overrides`, e.g. a new `role` column, or a household setting).
  - Hidden recurring groups (overrides) are left out of the forecast.
- `GET /api/forecast?days=60` → `{ start_balance_cents, payday, free_until_payday_cents,
  events: [{date, name, amount_cents, account_id, source}], daily: [{date, balance_cents}] }`.
  Per account and combined; household-scoped.
- The forecast is an estimate: variable spending (groceries etc.) is not in it. Option for
  later: subtract an average daily discretionary spend from the last 3 months.

**UI**
- `components/ForecastCard.tsx` on the Dashboard; chart with `ChartContainer` + table view.
- Query key `forecast`; invalidate it together with `transactions`, `recurring`, `debts`
  after imports and edits.

**Tests**
- Fixed `today`: monthly bill not yet paid is in the events, one already paid is not.
- Loan with schedule uses the schedule's instalment.
- Income detection: monthly salary found; one-off incoming transfer not.
- Balance line: start + events reconcile to the last day.
- Household isolation.

**Open questions**
- Which accounts count as "spendable" (all `checking`/`card` accounts, or a per-account flag)?
- Show the household total only, or per person (accounts have `owner_user_id`)?

---

## 2. Debt progress: actual vs plan

**Goal.** Show whether the payoff is on track compared with the plan you committed to, and
let you test a one-off extra payment.

**What the user sees**
- On Debts: "3 weeks ahead of plan" / "€240 behind plan", a chart of the planned total balance
  vs the actual (estimated) balance per month since the plan was saved.
- "Interest paid this year: €X" (sum of `loan_interest` rows) and "since the plan started".
- Debt-free countdown and milestones (each debt closed, 25/50/75% of the starting total) on the
  Dashboard.
- What-if: "One-off extra payment of €___ in month ___" → new debt-free date and interest
  saved, previewed without saving (like `?extra_cents=` today).

**Backend**
- New table `payoff_plan_snapshots` (household_id, created_at, strategy, extra_cents,
  `months_json`: planned total and per-debt balance per month). Written on `PUT /api/debts/plan`
  (only when strategy or extra changes) so the comparison has a fixed baseline.
- Actual balance per month: `estimated_balance()` logic applied at each month end
  (balance as of minus `loan_principal` rows booked up to that date).
- `simulate()` gets an optional `lump_sums: dict[month, cents]` applied to the current target
  debt in that month. `GET /api/debts/plan?lump_cents=&lump_month=` previews it.
- `GET /api/debts/progress` → snapshot info, monthly planned vs actual, interest paid
  (year / since snapshot), ahead/behind in cents and in months.
- Migration with `server_default`s; old households simply have no snapshot until they save.

**UI**
- `components/DebtProgress.tsx` (chart + table view, `--series-*` colours, one y-axis).
- What-if inputs inside `PayoffPlan.tsx` with `MoneyInput` and `MonthField`.

**Tests**
- Snapshot written on PUT, not on preview.
- Ahead/behind: actual principal above plan → ahead.
- Lump sum reduces months and interest; zero lump sum = same result as today.
- Interest paid sums `loan_interest` rows for the year only.

---

## 3. Price changes in recurring payments

**Goal.** Notice when a subscription or bill gets more expensive, when a new one appears, and
when one stops.

**What the user sees**
- On Recurring: a badge "€14.99 → €17.49 since Nov" on the row, and a "Changes" section at the
  top: price up/down, new this month, probably cancelled (no payment for two periods, which the
  service already treats as inactive).
- Dashboard: one line "2 subscriptions got more expensive" linking to Recurring.

**Backend**
- In `services/recurring.py`, per group: compare the last payment amount with the previous
  stable amount (the mode of the earlier payments). Report a change when it differs by more
  than a threshold (e.g. ≥ €0.50 and ≥ 3%) and has repeated, or is the latest payment.
- Add to the recurring response: `previous_amount_cents`, `changed_on`, `status`
  (`new` when the group became recurring within the last period, `stopped` when inactive
  within the last 2 periods).
- Loans with a schedule are excluded (their amount changes by design); variable bills
  (electricity) can be hidden from change alerts with an override flag `ignore_price_changes`.

**Tests**
- Netflix-like group 9.99 ×6 then 12.99 ×2 → change reported with the right date.
- One-off higher payment in the middle → not reported.
- Group under the threshold → not reported.
- Loan with schedule → never reported.

---

## 4. Tags

**Goal.** Labels that cut across categories ("Vacation 2026", "Car", "Child") to answer "how much
did this cost in total?"

**What the user sees**
- Tag chips on a transaction in Operations; add/remove from the edit dialog with a combobox
  that also creates new tags (same pattern as `CategorySelect`).
- Filter Operations by tag; bulk-tag selected rows.
- Settings → Tags: rename, colour (from `--series-*`), archive, delete.
- A tag summary: total spent, by category and by month, date range.
- Rules can add a tag (action alongside the category).

**Backend**
- Tables `tags` (household_id, name, colour index, archived) and `transaction_tags`
  (transaction_id, tag_id, unique pair). Cascade on delete.
- `CategoryRule` gets an optional `tag_id`; rule application adds the tag (never removes tags
  the user set by hand).
- `TransactionOut.tags`, `PATCH /api/transactions/{id}` accepts `tag_ids`, bulk endpoint
  `POST /api/transactions/tags` (`{ids, add, remove}`), `GET /api/transactions?tag_id=`.
- CRUD router `routers/tags.py`; `GET /api/reports/tag/{id}`.
- Transfers are excluded from tag spending totals (same rule as reports).
- Mirror rows (`hint="mirror"`) are read-only: tagging them → 409, as with other edits.

**Tests**
- Tag CRUD and household isolation (tagging with another household's tag → 404).
- Rule with tag applied on import and on "Apply rules".
- Tag report excludes transfers and sums correctly.

---

## 5. Rule suggestions

**Goal.** Fewer manual corrections after each import: when the same merchant gets the same
category by hand several times, offer to make it a rule.

**What the user sees**
- After a manual category change: toast "You set 'Rimi' → Groceries 3 times. Create a rule?"
  with an action button.
- Settings → Rules: a "Suggestions" list (pattern, category, how many transactions it would
  change now) with Create / Dismiss.

**Backend**
- `services/rules.py: suggest_rules(db, household_id)`: group `category_locked` rows by a
  normalized pattern (counterparty, or `rule_pattern()` from `routers/transactions.py` for
  transfers), keep groups where ≥ 3 rows share the same category and no existing rule already
  gives that result. Return pattern, category, count, and the number of unlocked rows that would
  change.
- Also suggest from uncategorized rows that share a counterparty with categorized ones.
- `GET /api/rules/suggestions`; `POST /api/rules/suggestions/dismiss` stores the dismissal in a
  small table `rule_suggestion_dismissals` (household_id, pattern, category_id) so it is not
  offered again.
- Creating a suggestion uses the existing rule creation + apply path.

**Tests**
- 3 locked rows same counterparty/category → suggested; 2 → not.
- Conflicting categories for one counterparty → not suggested (or the majority, if ≥ 75%).
- Existing rule that already matches → not suggested.
- Dismissed → not suggested again.

---

## 6. Latvian tax-refund report

**Goal.** Once a year, collect the expenses that reduce income tax in the annual declaration
(EDS), per person, so filing takes minutes.

**What the user sees**
- Reports (or Savings) → "Tax refund YYYY": per person and per group (medical, education,
  3rd-pillar pension, life insurance with a savings part, donations), list of payments with date,
  counterparty and amount, the total, and a note with the limit for that group.
- Export as CSV for the declaration.
- Warning when a payment cannot be assigned to a person (shared account).

**Backend**
- Mark what counts: a `tax_group` on categories (e.g. `medical`, `education`, `pension_3`,
  `life_insurance`, `donation`, or none), or a built-in tag per group once tags (#4) exist.
  Pension/life-insurance pots are already tracked as savings accounts: their pay-ins count too.
- Person: the account owner (`owner_user_id`); allow an override per transaction
  (`tax_person_user_id`) for payments made from a shared account.
- Limits per year in a small table or config (`tax_limits`: year, group, limit_cents,
  per_person), so they can be updated without a code change. **Verify the current limits and
  rules on vid.gov.lv before shipping; do not hard-code numbers from memory.**
- `GET /api/reports/tax?year=` and `GET /api/reports/tax.csv?year=` (relative link in the UI).
- New defaults: map the built-in categories (e.g. medicine/doctors, education) to tax groups,
  shipped via `DEFAULTS_VERSION` + `CATEGORIES_ADDED_IN`.

**Tests**
- Pay-ins to a pension pot are counted for the pot's owner.
- Category without a tax group → excluded; refunds (positive rows) reduce the total.
- Limit applied per person and per year; year boundaries by `booked_on`.
- CSV has the same totals as the JSON.

**Open questions**
- Which person do payments for a child count for?
- Should donations be in scope?

---

## Done means

For each item: backend tests added, `pnpm check` passes, screens checked at desktop and phone
width in both themes, both locales filled, `AGENTS.md` (domain model section) and `README.md`
(features) updated, roadmap in `AGENTS.md` adjusted.
