"""Cash-flow forecast: what the everyday accounts will hold over the next weeks.

Starts from each spendable account's balance (checking, card, cash) as of its last imported row
and adds what is expected to happen after that:

- active recurring outgoing payments (`recurring.detect`), stepped forward from the last payment;
  a loan with the bank's schedule uses the schedule's instalments instead;
- salary (`detect(direction="in")`): rows in the «Зарплата» category, one group per account;
- recurring transfers to another spendable account move money between accounts (the total does
  not change); to a pot or an untracked account they leave the total.

Statements are imported by hand, so an account's balance is only known up to its last row.
Anything expected after that (minus the cadence's tolerance, as a payment can be late) and not
covered by a payment yet is still to come; a date already past is booked on today as "late".
Hidden recurring payments are left out. Spending that is not regular (groceries, fuel) is not in
the forecast.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Account, AccountType, DebtScheduleEntry, RecurringOverride, Transaction
from app.services.recurring import CADENCES, Recurring, detect, step

SPENDABLE = (AccountType.checking, AccountType.card, AccountType.cash)

EventSource = Literal["recurring", "schedule", "income"]


@dataclass
class Event:
    day: date  # when it is expected
    name: str
    key: str
    amount_cents: int  # signed: negative = money out of `account_id`
    account_id: int
    kind: str  # bill | loan | savings | transfer | income
    source: EventSource
    to_account_id: int | None = None  # a transfer's spendable target account
    late: bool = False  # expected before today and not seen in the statements yet


@dataclass
class AccountForecast:
    account_id: int
    name: str
    balance_cents: int
    as_of: date | None  # last imported row
    lowest_cents: int
    lowest_on: date


@dataclass
class Forecast:
    today: date
    end: date
    balance_cents: int
    accounts: list[AccountForecast]
    events: list[Event]
    daily: list[tuple[date, int]]  # total of the spendable accounts at the end of each day
    free_until: date  # the day before payday, or the month's end without a regular income
    free_cents: int  # balance + everything expected up to `free_until`
    payday: date | None = None
    payday_name: str | None = None
    as_of: date | None = None  # oldest last-imported date among the accounts


def _month_end(day: date) -> date:
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1) - timedelta(days=1)


def _covered(r: Recurring, day: date) -> bool:
    tolerance = CADENCES[r.cadence][1]
    return any(abs((p.day - day).days) <= tolerance for p in r.payments)


def _expected_days(r: Recurring, after: date, end: date) -> list[date]:
    """Dates `r` is expected on in (after, end] that no payment covers yet."""
    dom = r.day_of_month or r.payments[-1].day.day
    anchor = r.payments[-1].day
    days: list[date] = []
    n = 1
    while (d := step(anchor, r.cadence, n, dom)) <= end:
        if d > after and not _covered(r, d):
            days.append(d)
        n += 1
    return days


def _balances(db: Session, accounts: dict[int, Account]) -> tuple[dict[int, int], dict[int, date]]:
    sums: dict[int, int] = {}
    last_row: dict[int, date] = {}
    if accounts:
        for account_id, total, last in db.execute(
            select(
                Transaction.account_id,
                func.sum(Transaction.amount_cents - Transaction.fee_cents),
                func.max(Transaction.booked_on),
            )
            .where(Transaction.account_id.in_(accounts))
            .group_by(Transaction.account_id)
        ):
            sums[account_id] = total or 0
            last_row[account_id] = last
    balance = {i: a.opening_balance_cents + sums.get(i, 0) for i, a in accounts.items()}
    return balance, last_row


def _events(
    db: Session, r: Recurring, name: str, after: date, end: date, today: date, spendable: set[int]
) -> list[Event]:
    incoming = r.kind == "income"
    planned: list[tuple[date, int, EventSource]]
    schedule = []
    if r.debt_id:
        schedule = db.scalars(
            select(DebtScheduleEntry)
            .where(
                DebtScheduleEntry.debt_id == r.debt_id,
                DebtScheduleEntry.due_on > after,
                DebtScheduleEntry.due_on <= end,
            )
            .order_by(DebtScheduleEntry.due_on)
        ).all()
    if schedule:
        planned = [
            (e.due_on, e.principal_cents + e.interest_cents + e.fee_cents, "schedule")
            for e in schedule
            if not _covered(r, e.due_on)
        ]
    else:
        source: EventSource = "income" if incoming else "recurring"
        planned = [(d, r.amount_cents, source) for d in _expected_days(r, after, end)]
    target = r.target_account_id if r.target_account_id in spendable else None
    return [
        Event(
            day=day,
            name=name,
            key=r.key,
            amount_cents=amount if incoming else -amount,
            account_id=r.account_id,
            kind=r.kind,
            source=source,
            to_account_id=target,
            late=day < today,
        )
        for day, amount, source in planned
    ]


def build(db: Session, household_id: int, today: date, days: int = 60) -> Forecast:
    end = today + timedelta(days=days)
    accounts = {
        a.id: a
        for a in db.scalars(
            select(Account)
            .where(
                Account.household_id == household_id,
                Account.type.in_(SPENDABLE),
                Account.is_archived.is_(False),
            )
            .order_by(Account.id)
        )
    }
    balance, last_row = _balances(db, accounts)
    overrides = {
        o.key: o
        for o in db.scalars(
            select(RecurringOverride).where(RecurringOverride.household_id == household_id)
        )
    }

    groups: list[Recurring] = []
    events: list[Event] = []
    for r in detect(db, household_id, today) + detect(db, household_id, today, "in"):
        o = overrides.get(r.key)
        if not r.active or r.account_id not in accounts or (o and o.hidden):
            continue
        groups.append(r)
        # a date a little before the last import may still be paid late
        after = last_row.get(r.account_id, today) - timedelta(days=CADENCES[r.cadence][1] + 1)
        name = o.name if o and o.name else r.name
        events += _events(db, r, name, after, end, today, set(accounts))
    events.sort(key=lambda e: (e.day, e.amount_cents, e.name))

    # walk the days; late events land on today
    changes: dict[date, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for e in events:
        on = max(e.day, today)
        changes[on][e.account_id] += e.amount_cents
        if e.to_account_id:
            changes[on][e.to_account_id] -= e.amount_cents
    running = dict(balance)
    lowest = {i: (running[i], today) for i in accounts}
    daily: list[tuple[date, int]] = []
    day = today
    while day <= end:
        for account_id, delta in changes.get(day, {}).items():
            running[account_id] += delta
            if running[account_id] < lowest[account_id][0]:
                lowest[account_id] = (running[account_id], day)
        daily.append((day, sum(running.values())))
        day += timedelta(days=1)

    # payday: the next expected date of the largest salary
    income = [r for r in groups if r.kind == "income"]
    main = max(income, key=lambda r: r.amount_cents) if income else None
    pay = next((e for e in events if main and e.key == main.key and e.day > today), None)
    free_until = pay.day - timedelta(days=1) if pay else min(_month_end(today), end)
    total = sum(balance.values())
    free = total + sum(
        e.amount_cents for e in events if max(e.day, today) <= free_until and not e.to_account_id
    )
    return Forecast(
        today=today,
        end=end,
        balance_cents=total,
        accounts=[
            AccountForecast(
                account_id=i,
                name=a.name,
                balance_cents=balance[i],
                as_of=last_row.get(i),
                lowest_cents=lowest[i][0],
                lowest_on=lowest[i][1],
            )
            for i, a in accounts.items()
        ],
        events=events,
        daily=daily,
        free_until=free_until,
        free_cents=free,
        payday=pay.day if pay else None,
        payday_name=pay.name if pay else None,
        as_of=min(last_row.values()) if last_row else None,
    )
