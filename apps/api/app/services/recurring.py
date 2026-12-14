"""Recurring payments found in the imported statements: subscriptions, bills, loan instalments,
regular savings transfers.

Outgoing rows are grouped by who/what they are for (`payment_key`: the counterparty and the
description without anything containing digits, which carries dates, card numbers and contract
numbers; a loan's principal and interest by its contract number). Rows of one group on one day
are one payment. A group is recurring when it has at least three payments and most gaps between
them are about one period apart (a week, a month, three months); it is "active" while the last
payment is less than two periods old.

For a month, each active payment gets the dates it is expected on (stepping by its period from
the last payment) and is matched with the actual payments in that month.

`detect(direction="in")` finds regular salary: incoming rows (not transfers between the family's
own accounts) in the built-in «Зарплата» category or its sub-categories, one group per account
(key "in:salary:<account id>"). The category, not the payer's name, decides: banks write the
employer differently from month to month, and the description changes too.
"""

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from statistics import median
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Account, AccountType, Category, CategoryKind, Debt, Transaction

SALARY_CATEGORY = "Зарплата"  # name_ru of the built-in income category (seed.py)

Cadence = Literal["weekly", "monthly", "quarterly"]
Direction = Literal["out", "in"]
# name -> (typical gap in days, allowed deviation in days, months per step or None for days)
CADENCES: dict[Cadence, tuple[int, int, int | None]] = {
    "weekly": (7, 2, None),
    "monthly": (30, 5, 1),
    "quarterly": (91, 10, 3),
}
MIN_PAYMENTS = 3
REGULAR_SHARE = 0.75  # share of gaps that must fit the period
VARIES = 0.05  # amounts more than 5% apart are "about"
POT_TYPES = (AccountType.savings, AccountType.investment)

HAS_DIGIT = re.compile(r"\S*\d\S*")
SPACES = re.compile(r"\s+")


def _norm(text: str | None) -> str:
    text = HAS_DIGIT.sub(" ", (text or "").lower())
    return SPACES.sub(" ", text.replace("*", " ")).strip(" -/:,.")


def payment_key(tx: Transaction) -> str:
    if tx.reference and tx.hint in ("loan_principal", "loan_interest"):
        return f"loan:{tx.reference.strip().lower()}"
    return f"{_norm(tx.counterparty)}|{_norm(tx.description)[:60]}"


@dataclass
class Payment:
    """All rows of one group on one day."""

    day: date
    amount_cents: int  # positive: money out (money in, for income)
    transaction_ids: list[int]


@dataclass
class Recurring:
    key: str
    debt_id: int | None
    name: str
    cadence: Cadence
    amount_cents: int  # typical (median of the last three)
    amount_varies: bool
    account_id: int
    category_id: int | None
    kind: Literal["bill", "loan", "savings", "transfer", "income"]
    payments: list[Payment]
    active: bool
    next_due: date | None
    day_of_month: int | None
    # the account a transfer's other leg is in (None: untracked, or not a transfer)
    target_account_id: int | None = None


def _add_months(day: date, months: int, dom: int) -> date:
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    month += 1
    last = (date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1)).day
    return date(year, month, min(dom, last))


def step(day: date, cadence: Cadence, n: int, dom: int) -> date:
    days, _, months = CADENCES[cadence]
    return _add_months(day, months * n, dom) if months else day + timedelta(days=days * n)


def _cadence(days: list[date]) -> Cadence | None:
    gaps = [(b - a).days for a, b in zip(days, days[1:], strict=False)]
    if not gaps:
        return None
    typical = median(gaps)
    for name, (period, tolerance, _) in CADENCES.items():
        if abs(typical - period) > tolerance:
            continue
        # a skipped period (two in one gap) still counts as regular
        fits = sum(1 for g in gaps if any(abs(g - k * period) <= tolerance * k for k in (1, 2)))
        if fits / len(gaps) >= REGULAR_SHARE:
            return name
    return None


LONG_NUMBER = re.compile(r"/?\b\d{3,}\b")


def _name(rows: list[Transaction], key: str, debts: dict[int, str]) -> str:
    last = rows[-1]
    if key.startswith("loan:"):
        linked = next((debts[t.debt_id] for t in reversed(rows) if t.debt_id in debts), None)
        return linked or last.reference or key[5:]
    if last.counterparty and last.counterparty.strip():
        text, cleaned = last.counterparty.strip(), LONG_NUMBER.sub(" ", last.counterparty)
    else:
        text, cleaned = last.description, HAS_DIGIT.sub(" ", last.description)
    cleaned = SPACES.sub(" ", cleaned).strip(" -/:,.")
    return (cleaned or text)[:80]


def salary_category_ids(db: Session, household_id: int) -> set[int]:
    """The salary category and everything under it."""
    cats = db.execute(
        select(Category.id, Category.parent_id, Category.name_ru).where(
            Category.household_id == household_id, Category.kind == CategoryKind.income
        )
    ).all()
    ids = {i for i, parent, name in cats if parent is None and name == SALARY_CATEGORY}
    while True:
        more = {i for i, parent, _ in cats if parent in ids and i not in ids}
        if not more:
            return ids
        ids |= more


def detect(
    db: Session, household_id: int, today: date, direction: Direction = "out"
) -> list[Recurring]:
    accounts = {
        a.id: a for a in db.scalars(select(Account).where(Account.household_id == household_id))
    }
    debts = {
        i: n
        for i, n in db.execute(select(Debt.id, Debt.name).where(Debt.household_id == household_id))
    }
    incoming = direction == "in"
    query = select(Transaction).where(
        Transaction.household_id == household_id,
        Transaction.amount_cents > 0 if incoming else Transaction.amount_cents < 0,
        Transaction.booked_on <= today,
        (Transaction.hint.is_(None)) | (Transaction.hint != "mirror"),
    )
    if incoming:
        query = query.where(
            Transaction.transfer_id.is_(None),  # own money moving is not income
            Transaction.category_id.in_(salary_category_ids(db, household_id)),
        )
    rows = list(db.scalars(query.order_by(Transaction.booked_on, Transaction.id)))
    other_leg: dict[int, int] = {}
    transfer_ids = {t.transfer_id for t in rows if t.transfer_id}
    if transfer_ids and not incoming:
        for transfer_id, account_id in db.execute(
            select(Transaction.transfer_id, Transaction.account_id).where(
                Transaction.transfer_id.in_(transfer_ids), Transaction.amount_cents > 0
            )
        ):
            other_leg[transfer_id] = account_id

    groups: dict[str, list[Transaction]] = defaultdict(list)
    for tx in rows:
        if accounts[tx.account_id].type in POT_TYPES:
            continue  # fees inside a pot are not something to pay
        groups[f"in:salary:{tx.account_id}" if incoming else payment_key(tx)].append(tx)

    found: list[Recurring] = []
    for key, txs in groups.items():
        by_day: dict[date, Payment] = {}
        for tx in txs:
            p = by_day.setdefault(tx.booked_on, Payment(tx.booked_on, 0, []))
            p.amount_cents += abs(tx.amount_cents)
            p.transaction_ids.append(tx.id)
        payments = sorted(by_day.values(), key=lambda p: p.day)
        if len(payments) < MIN_PAYMENTS:
            continue
        cadence = _cadence([p.day for p in payments])
        if cadence is None:
            continue
        recent = [p.amount_cents for p in payments[-3:]]
        typical = int(median(recent))
        varies = max(recent) - min(recent) > VARIES * typical
        dom = Counter(p.day.day for p in payments[-6:]).most_common(1)[0][0]
        last = payments[-1].day
        period_days = CADENCES[cadence][0]
        active = (today - last).days <= 2 * period_days
        next_due = step(last, cadence, 1, dom) if active else None
        while next_due and next_due < today - timedelta(days=CADENCES[cadence][1]):
            next_due = step(next_due, cadence, 1, dom)
        last_tx = txs[-1]
        target = other_leg.get(last_tx.transfer_id) if last_tx.transfer_id else None
        if incoming:
            kind = "income"
        elif key.startswith("loan:"):
            kind = "loan"
        elif last_tx.transfer_id:
            kind = "savings" if target and accounts[target].type in POT_TYPES else "transfer"
        else:
            kind = "bill"
        categories = Counter(t.category_id for t in txs[-6:] if t.category_id)
        found.append(
            Recurring(
                key=key,
                debt_id=next((t.debt_id for t in reversed(txs) if t.debt_id), None),
                name=_name(txs, key, debts),
                cadence=cadence,
                amount_cents=typical,
                amount_varies=varies,
                account_id=last_tx.account_id,
                category_id=categories.most_common(1)[0][0] if categories else None,
                kind=kind,
                payments=payments,
                active=active,
                next_due=next_due,
                day_of_month=dom if cadence != "weekly" else None,
                target_account_id=target,
            )
        )
    found.sort(key=lambda r: (not r.active, r.day_of_month or 0, r.name.lower()))
    return found


@dataclass
class MonthStatus:
    expected: list[date] = field(default_factory=list)
    paid: list[Payment] = field(default_factory=list)
    status: Literal["paid", "due", "overdue", "none"] = "none"
    expected_cents: int = 0
    paid_cents: int = 0
    remaining_cents: int = 0
    next_on: date | None = None


def month_status(r: Recurring, start: date, end: date, today: date) -> MonthStatus:
    """Expected and actual payments of `r` in [start, end)."""
    _, tolerance, _ = CADENCES[r.cadence]
    dom = r.day_of_month or r.payments[-1].day.day
    anchor = r.payments[-1].day
    expected: list[date] = []
    if r.active or anchor >= start:
        # walk back to before the month, then forward through it
        n = 0
        while step(anchor, r.cadence, n, dom) >= start - timedelta(days=tolerance):
            n -= 1
        while (d := step(anchor, r.cadence, n, dom)) < end:
            if d >= start:
                expected.append(d)
            n += 1
    if not r.active:
        expected = [d for d in expected if d <= anchor]
    paid = [p for p in r.payments if start <= p.day < end]
    s = MonthStatus(expected=expected, paid=paid)
    s.paid_cents = sum(p.amount_cents for p in paid)
    unmatched = [
        d for d in expected if not any(abs((p.day - d).days) <= tolerance for p in r.payments)
    ]
    # a payment made early or late in the month still covers that month's instalment
    spare = len(paid) - (len(expected) - len(unmatched))
    if spare > 0:
        unmatched = unmatched[spare:]
    s.expected_cents = max(s.paid_cents, r.amount_cents * len(expected))
    s.remaining_cents = r.amount_cents * len(unmatched)
    if unmatched:
        s.next_on = unmatched[0]
        late = unmatched[0] + timedelta(days=tolerance) < today
        s.status = "overdue" if late else "due"
    elif paid:
        s.status = "paid"
    return s
