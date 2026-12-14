from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import DebtScheduleEntry, RecurringOverride
from app.routers.transactions import month_range
from app.services.recurring import Cadence, detect, month_status

router = APIRouter(prefix="/api/recurring", tags=["recurring"])


class RecurringMonth(BaseModel):
    status: str  # paid | due | overdue | none
    expected_cents: int
    paid_cents: int
    remaining_cents: int
    next_on: date | None
    paid_on: list[date]


class RecurringItem(BaseModel):
    key: str
    name: str
    detected_name: str
    cadence: Cadence
    kind: str  # bill | loan | savings | transfer
    amount_cents: int
    amount_varies: bool
    account_id: int
    category_id: int | None
    debt_id: int | None
    day_of_month: int | None
    payments_count: int
    last_paid_on: date
    last_amount_cents: int
    first_paid_on: date
    active: bool
    hidden: bool
    next_due: date | None
    month: RecurringMonth


class RecurringReport(BaseModel):
    month: str
    items: list[RecurringItem]
    expected_cents: int  # active, not hidden
    paid_cents: int
    remaining_cents: int


class RecurringOverrideIn(BaseModel):
    key: str = Field(min_length=1, max_length=200)
    name: str | None = Field(default=None, max_length=100)
    hidden: bool | None = None


@router.get("", response_model=RecurringReport)
def recurring(user: CurrentUser, db: DbSession, month: str | None = None) -> RecurringReport:
    today = date.today()
    month = month or today.strftime("%Y-%m")
    start, end = month_range(month)
    overrides = {
        o.key: o
        for o in db.scalars(
            select(RecurringOverride).where(RecurringOverride.household_id == user.household_id)
        )
    }
    items = []
    for r in detect(db, user.household_id, today):
        s = month_status(r, start, end, today)
        expected, remaining = s.expected_cents, s.remaining_cents
        amount = r.amount_cents
        if r.debt_id and s.expected:
            # a loan with the bank's schedule: that month's instalment, not the past average
            entry = db.scalar(
                select(DebtScheduleEntry).where(
                    DebtScheduleEntry.debt_id == r.debt_id,
                    DebtScheduleEntry.due_on >= start,
                    DebtScheduleEntry.due_on < end,
                )
            )
            if entry:
                amount = entry.principal_cents + entry.interest_cents + entry.fee_cents
                expected = max(s.paid_cents, amount)
                remaining = amount if remaining else 0
        o = overrides.get(r.key)
        items.append(
            RecurringItem(
                key=r.key,
                name=(o.name if o and o.name else r.name),
                detected_name=r.name,
                cadence=r.cadence,
                kind=r.kind,
                amount_cents=amount,
                amount_varies=r.amount_varies,
                account_id=r.account_id,
                category_id=r.category_id,
                debt_id=r.debt_id,
                day_of_month=r.day_of_month,
                payments_count=len(r.payments),
                last_paid_on=r.payments[-1].day,
                last_amount_cents=r.payments[-1].amount_cents,
                first_paid_on=r.payments[0].day,
                active=r.active,
                hidden=bool(o and o.hidden),
                next_due=r.next_due,
                month=RecurringMonth(
                    status=s.status,
                    expected_cents=expected if s.expected or s.paid else 0,
                    paid_cents=s.paid_cents,
                    remaining_cents=remaining,
                    next_on=s.next_on,
                    paid_on=[p.day for p in s.paid],
                ),
            )
        )
    counted = [i for i in items if not i.hidden and (i.active or i.month.paid_cents)]
    return RecurringReport(
        month=month,
        items=items,
        expected_cents=sum(i.month.expected_cents for i in counted),
        paid_cents=sum(i.month.paid_cents for i in counted),
        remaining_cents=sum(i.month.remaining_cents for i in counted),
    )


@router.put("/override", status_code=204)
def save_override(body: RecurringOverrideIn, user: CurrentUser, db: DbSession) -> None:
    o = db.scalar(
        select(RecurringOverride).where(
            RecurringOverride.household_id == user.household_id, RecurringOverride.key == body.key
        )
    )
    if o is None:
        o = RecurringOverride(household_id=user.household_id, key=body.key, hidden=False)
        db.add(o)
    fields = body.model_dump(exclude_unset=True)
    if "name" in fields:
        o.name = (body.name or "").strip() or None
    if body.hidden is not None:
        o.hidden = body.hidden
    db.commit()
