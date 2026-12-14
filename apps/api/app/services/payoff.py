"""Debt payoff plans: month-by-month simulation of paying off all open debts.

Every month each debt grows by its monthly interest (annual rate / 12) and gets its minimum
payment. With "snowball" or "avalanche", the household pays the same total every month (the sum
of all minimums plus the extra amount): what a paid-off debt no longer needs rolls over to the
next one, and everything left over goes to the target debt. Snowball targets the smallest
balance first (quick wins), avalanche the highest rate first (least interest). "minimum" pays the
minimums plus the extra on one chosen debt (then on the next by rate), but a paid-off debt's
minimum does not roll over. "baseline" is the reference everything is compared with: only the
minimums, no extra, nothing rolls over (for a debt with a bank schedule, that schedule).

The starting balance is the debt's balance on its "as of" date minus the principal paid by linked
bank payments since then, so the plan follows imported statements.

A debt with a lender's repayment schedule (`debt_schedule`) follows it instead: each month's
minimum is that instalment's principal plus its interest, the interest scaled by how far the
balance is below the scheduled one (so paying extra lowers it). Without extra money the plan
reproduces the bank's schedule to the cent.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Debt, DebtScheduleEntry, Transaction

Strategy = Literal["baseline", "minimum", "snowball", "avalanche"]
STRATEGIES: tuple[Strategy, ...] = ("baseline", "minimum", "snowball", "avalanche")
ROLL_OVER = ("snowball", "avalanche")  # a paid-off debt's minimum moves on to the next one
MAX_MONTHS = 600  # 50 years: anything longer is reported as "never"


@dataclass
class PlanDebt:
    id: int
    name: str
    balance_cents: int
    annual_rate_pct: float
    minimum_payment_cents: int
    # "YYYY-MM" -> (balance before, principal, interest) from the lender's schedule
    schedule: dict[str, tuple[int, int, int]] = field(default_factory=dict)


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
    payments: list[int] = field(default_factory=list)  # paid in each month (principal + interest)
    interest: list[int] = field(default_factory=list)  # interest charged in each month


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
            entries = db.scalars(select(DebtScheduleEntry).where(DebtScheduleEntry.debt_id == d.id))
            out.append(
                PlanDebt(
                    id=d.id,
                    name=d.name,
                    balance_cents=balance,
                    annual_rate_pct=float(d.annual_rate_pct or 0),
                    minimum_payment_cents=d.minimum_payment_cents,
                    schedule={
                        e.due_on.strftime("%Y-%m"): (
                            e.opening_balance_cents,
                            e.principal_cents,
                            e.interest_cents,
                        )
                        for e in entries
                    },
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


def default_extra_debt(debts: list[PlanDebt], chosen: int | None) -> int | None:
    """The debt "minimum" puts the extra on: the chosen one if it is open, else the highest rate."""
    if any(d.id == chosen for d in debts):
        return chosen
    order = _target_order("avalanche", debts, {d.id: d.balance_cents for d in debts})
    return order[0] if order else None


def simulate(
    debts: list[PlanDebt],
    strategy: Strategy,
    extra_cents: int,
    start: date,
    first_debt_id: int | None = None,
) -> StrategyResult:
    """Simulate from the month after `start`; month 1 is the first payment.

    `first_debt_id` is where "minimum" puts the extra first (default: the highest rate).
    """
    if strategy == "baseline":
        extra_cents = 0
    first = default_extra_debt(debts, first_debt_id)
    balance = {d.id: d.balance_cents for d in debts}
    interest = {d.id: 0 for d in debts}
    payoff: dict[int, int] = {}
    totals: list[int] = []
    payments: list[int] = []
    month_interest: list[int] = []
    paid_total = 0
    month = 0
    while any(balance.values()) and month < MAX_MONTHS:
        month += 1
        key = _month(start, month)
        due: dict[int, int] = {}  # this month's minimum per debt
        budget = extra_cents  # the same as if no debt had been paid off early
        charged = 0
        for d in debts:
            entry = d.schedule.get(key)
            if entry:
                opening, principal, scheduled_interest = entry
                budget += principal + scheduled_interest
            else:
                budget += d.minimum_payment_cents
            if balance[d.id] <= 0:
                continue
            if entry and opening > 0:
                charge = round(scheduled_interest * balance[d.id] / opening)
                due[d.id] = principal + charge
            else:
                charge = round(balance[d.id] * d.annual_rate_pct / 1200)
                due[d.id] = d.minimum_payment_cents
            balance[d.id] += charge
            interest[d.id] += charge
            charged += charge
        paid_now = 0
        for d in debts:
            pay = min(due.get(d.id, 0), balance[d.id])
            balance[d.id] -= pay
            paid_now += pay
        if strategy in ROLL_OVER:
            left, order = budget - paid_now, _target_order(strategy, debts, balance)
        else:  # only the extra, on the chosen debt first
            order = _target_order("avalanche", debts, balance)
            if first in order:
                order.remove(first)
                order.insert(0, first)
            left = extra_cents
        if left > 0:
            for debt_id in order:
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
        payments.append(paid_now)
        month_interest.append(charged)
        if strategy not in ROLL_OVER and paid_now == 0:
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
        payments=payments,
        interest=month_interest,
    )


def apply_schedule(db: Session, debt: Debt, rows: list, today: date) -> None:
    """Store the lender's schedule and take the debt's numbers from it.

    The first row's balance is what was owed before that instalment, so it becomes the balance as
    of the day before; linked payments after that date are subtracted as usual. The rate is the
    average of the first year's interest (banks count actual days, so months differ), and the
    monthly payment is the next instalment due after `today`.
    """
    debt.schedule.clear()
    db.flush()
    for r in rows:
        debt.schedule.append(
            DebtScheduleEntry(
                due_on=r.due_on,
                opening_balance_cents=r.opening_balance_cents,
                principal_cents=r.principal_cents,
                interest_cents=r.interest_cents,
                fee_cents=r.fee_cents,
            )
        )
    first = rows[0]
    debt.current_balance_cents = first.opening_balance_cents
    debt.balance_as_of = first.due_on - timedelta(days=1)
    debt.payment_day = first.due_on.day
    if not debt.original_amount_cents:
        debt.original_amount_cents = first.opening_balance_cents
    year = [r for r in rows[:12] if r.opening_balance_cents > 0]
    if year:
        rate = sum(r.interest_cents for r in year) / sum(r.opening_balance_cents for r in year)
        debt.annual_rate_pct = round(rate * 1200, 3)
    upcoming = next((r for r in rows if r.due_on > today), rows[-1])
    debt.minimum_payment_cents = upcoming.principal_cents + upcoming.interest_cents
    db.flush()
