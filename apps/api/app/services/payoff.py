"""Debt payoff plans: month-by-month simulation of paying off all open debts.

Every month each debt grows by its monthly interest (annual rate / 12) and gets its minimum
payment. With "snowball" or "avalanche", the household pays the same total every month (the sum
of all minimums plus the extra amount): what a paid-off debt no longer needs rolls over to the
next one, and everything left over goes to the target debt. Snowball targets the smallest
balance first (quick wins), avalanche the highest rate first (least interest). "minimum" is the
baseline: only the minimums, nothing rolls over.

The starting balance is the debt's balance on its "as of" date minus the principal paid by linked
bank payments since then, so the plan follows imported statements.
"""

from dataclasses import dataclass, field
from datetime import date
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Debt, Transaction

Strategy = Literal["minimum", "snowball", "avalanche"]
STRATEGIES: tuple[Strategy, ...] = ("minimum", "snowball", "avalanche")
MAX_MONTHS = 600  # 50 years: anything longer is reported as "never"


@dataclass
class PlanDebt:
    id: int
    name: str
    balance_cents: int
    annual_rate_pct: float
    minimum_payment_cents: int


@dataclass
class DebtOutcome:
    debt_id: int
    order: int  # 1 = paid off first
    payoff_month: str | None  # "YYYY-MM", None if never within MAX_MONTHS
    interest_cents: int = 0


@dataclass
class StrategyResult:
    strategy: Strategy
    months: int | None  # None = not paid off within MAX_MONTHS
    debt_free_month: str | None
    total_interest_cents: int
    total_paid_cents: int
    debts: list[DebtOutcome]
    balances: list[int] = field(default_factory=list)  # total left after each month


def principal_paid_since(db: Session, debt: Debt) -> int:
    """Principal paid by linked bank rows after the balance date (positive cents)."""
    paid = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_cents), 0)).where(
            Transaction.debt_id == debt.id,
            Transaction.hint == "loan_principal",
            Transaction.booked_on > debt.balance_as_of,
        )
    )
    return -int(paid or 0)


def estimated_balance(db: Session, debt: Debt) -> int:
    return max(0, debt.current_balance_cents - principal_paid_since(db, debt))


def plan_debts(db: Session, household_id: int) -> list[PlanDebt]:
    debts = db.scalars(
        select(Debt)
        .where(Debt.household_id == household_id, Debt.is_closed.is_(False))
        .order_by(Debt.id)
    )
    out = []
    for d in debts:
        balance = estimated_balance(db, d)
        if balance > 0:
            out.append(
                PlanDebt(
                    id=d.id,
                    name=d.name,
                    balance_cents=balance,
                    annual_rate_pct=float(d.annual_rate_pct or 0),
                    minimum_payment_cents=d.minimum_payment_cents,
                )
            )
    return out


def month_after(day: date) -> str:
    return _month(day, 1)


def _month(start: date, offset: int) -> str:
    index = start.year * 12 + start.month - 1 + offset
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _target_order(strategy: Strategy, debts: list[PlanDebt], balance: dict[int, int]) -> list[int]:
    open_ids = [d.id for d in debts if balance[d.id] > 0]
    by_id = {d.id: d for d in debts}
    if strategy == "snowball":
        key = lambda i: (balance[i], -by_id[i].annual_rate_pct, i)  # noqa: E731
    else:
        key = lambda i: (-by_id[i].annual_rate_pct, balance[i], i)  # noqa: E731
    return sorted(open_ids, key=key)


def simulate(
    debts: list[PlanDebt], strategy: Strategy, extra_cents: int, start: date
) -> StrategyResult:
    """Simulate from the month after `start`; month 1 is the first payment."""
    balance = {d.id: d.balance_cents for d in debts}
    interest = {d.id: 0 for d in debts}
    payoff: dict[int, int] = {}
    budget = sum(d.minimum_payment_cents for d in debts) + extra_cents
    totals: list[int] = []
    paid_total = 0
    month = 0
    while any(balance.values()) and month < MAX_MONTHS:
        month += 1
        for d in debts:
            if balance[d.id] > 0:
                charge = round(balance[d.id] * d.annual_rate_pct / 1200)
                balance[d.id] += charge
                interest[d.id] += charge
        paid_now = 0
        for d in debts:
            pay = min(d.minimum_payment_cents, balance[d.id])
            balance[d.id] -= pay
            paid_now += pay
        if strategy != "minimum":
            left = budget - paid_now
            for debt_id in _target_order(strategy, debts, balance):
                if left <= 0:
                    break
                pay = min(left, balance[debt_id])
                balance[debt_id] -= pay
                left -= pay
                paid_now += pay
        paid_total += paid_now
        for d in debts:
            if balance[d.id] == 0 and d.id not in payoff:
                payoff[d.id] = month
        totals.append(sum(balance.values()))
        if strategy == "minimum" and paid_now == 0:
            break  # nothing is being paid: it will never end

    done = not any(balance.values())
    ranked = sorted(debts, key=lambda d: (payoff.get(d.id, MAX_MONTHS + 1), d.id))
    outcomes = [
        DebtOutcome(
            debt_id=d.id,
            order=n,
            payoff_month=_month(start, payoff[d.id]) if d.id in payoff else None,
            interest_cents=interest[d.id],
        )
        for n, d in enumerate(ranked, start=1)
    ]
    return StrategyResult(
        strategy=strategy,
        months=month if done else None,
        debt_free_month=_month(start, month) if done else None,
        total_interest_cents=sum(interest.values()),
        total_paid_cents=paid_total,
        debts=sorted(outcomes, key=lambda o: o.order),
        balances=totals,
    )
