from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.importers import StatementError
from app.importers.loan_schedule import parse_schedule
from app.models import Debt, DebtScheduleEntry, Household, Transaction, User
from app.schemas import (
    DebtCreate,
    DebtOut,
    DebtUpdate,
    PayoffDebt,
    PayoffPlan,
    PayoffSettings,
    PayoffStrategyResult,
    ScheduleEntryOut,
    ScheduleImport,
    ScheduleImportResult,
)
from app.services import payoff
from app.services.matching import link_debt_payments

router = APIRouter(prefix="/api/debts", tags=["debts"])


def _get(db: DbSession, user: User, debt_id: int) -> Debt:
    debt = db.get(Debt, debt_id)
    if debt is None or debt.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("debt_not_found"))
    return debt


def _out(db: Session, debt: Debt) -> DebtOut:
    return DebtOut.model_validate(debt).model_copy(
        update={
            "estimated_balance_cents": payoff.estimated_balance(db, debt),
            "schedule_rows": len(debt.schedule),
            "schedule_end": debt.schedule[-1].due_on if debt.schedule else None,
        }
    )


@router.get("", response_model=list[DebtOut])
def list_debts(user: CurrentUser, db: DbSession) -> list[DebtOut]:
    debts = db.scalars(select(Debt).where(Debt.household_id == user.household_id).order_by(Debt.id))
    return [_out(db, d) for d in debts]


def _plan(db: Session, household: Household, extra_cents: int, today: date) -> PayoffPlan:
    debts = payoff.plan_debts(db, household.id)
    results = [
        payoff.simulate(debts, s, extra_cents if s != "minimum" else 0, today)
        for s in payoff.STRATEGIES
    ]
    return PayoffPlan(
        extra_cents=extra_cents,
        strategy=household.payoff_strategy,
        start_month=payoff.month_after(today),
        monthly_payment_cents=sum(d.minimum_payment_cents for d in debts) + extra_cents,
        debts=[PayoffDebt(**asdict(d)) for d in debts],
        strategies=[PayoffStrategyResult(**asdict(r)) for r in results],
    )


@router.get("/plan", response_model=PayoffPlan)
def get_plan(
    user: CurrentUser,
    db: DbSession,
    extra_cents: int | None = Query(None, ge=0, le=100_000_000),
) -> PayoffPlan:
    """The saved plan; `extra_cents` previews another extra amount without saving it."""
    household = db.get(Household, user.household_id)
    extra = household.payoff_extra_cents if extra_cents is None else extra_cents
    return _plan(db, household, extra, date.today())


@router.put("/plan", response_model=PayoffPlan)
def save_plan(body: PayoffSettings, user: CurrentUser, db: DbSession) -> PayoffPlan:
    household = db.get(Household, user.household_id)
    household.payoff_extra_cents = body.extra_cents
    household.payoff_strategy = body.strategy
    db.commit()
    return _plan(db, household, body.extra_cents, date.today())


@router.post("", response_model=DebtOut, status_code=status.HTTP_201_CREATED)
def create_debt(body: DebtCreate, user: CurrentUser, db: DbSession) -> DebtOut:
    debt = Debt(household_id=user.household_id, **body.model_dump())
    db.add(debt)
    db.flush()
    link_debt_payments(db, user.household_id)
    db.commit()
    return _out(db, debt)


@router.patch("/{debt_id}", response_model=DebtOut)
def update_debt(debt_id: int, body: DebtUpdate, user: CurrentUser, db: DbSession) -> DebtOut:
    debt = _get(db, user, debt_id)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(debt, key, value)
    db.flush()
    link_debt_payments(db, user.household_id)
    db.commit()
    return _out(db, debt)


@router.delete("/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_debt(debt_id: int, user: CurrentUser, db: DbSession) -> None:
    debt = _get(db, user, debt_id)
    for tx in db.scalars(select(Transaction).where(Transaction.debt_id == debt.id)):
        tx.debt_id = None
    db.delete(debt)
    db.commit()


@router.get("/{debt_id}/schedule", response_model=list[ScheduleEntryOut])
def get_schedule(debt_id: int, user: CurrentUser, db: DbSession) -> list[DebtScheduleEntry]:
    return list(_get(db, user, debt_id).schedule)


@router.post("/{debt_id}/schedule", response_model=ScheduleImportResult)
def import_schedule(
    debt_id: int, body: ScheduleImport, user: CurrentUser, db: DbSession
) -> ScheduleImportResult:
    """Replace the debt's schedule with a pasted one and take balance, rate and payment from it."""
    debt = _get(db, user, debt_id)
    try:
        rows = parse_schedule(body.text)
    except StatementError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e)) from e
    payoff.apply_schedule(db, debt, rows, date.today())
    db.commit()
    db.refresh(debt)
    return ScheduleImportResult(
        debt=_out(db, debt),
        rows=len(rows),
        first_due=rows[0].due_on,
        last_due=rows[-1].due_on,
        total_interest_cents=sum(r.interest_cents for r in rows),
    )


@router.delete("/{debt_id}/schedule", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(debt_id: int, user: CurrentUser, db: DbSession) -> None:
    debt = _get(db, user, debt_id)
    debt.schedule.clear()
    db.commit()
