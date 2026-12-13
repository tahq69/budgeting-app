from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Debt, Transaction, User
from app.schemas import DebtCreate, DebtOut, DebtUpdate
from app.services.matching import link_debt_payments

router = APIRouter(prefix="/api/debts", tags=["debts"])


def _get(db: DbSession, user: User, debt_id: int) -> Debt:
    debt = db.get(Debt, debt_id)
    if debt is None or debt.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("debt_not_found"))
    return debt


@router.get("", response_model=list[DebtOut])
def list_debts(user: CurrentUser, db: DbSession) -> list[Debt]:
    return list(
        db.scalars(select(Debt).where(Debt.household_id == user.household_id).order_by(Debt.id))
    )


@router.post("", response_model=DebtOut, status_code=status.HTTP_201_CREATED)
def create_debt(body: DebtCreate, user: CurrentUser, db: DbSession) -> Debt:
    debt = Debt(household_id=user.household_id, **body.model_dump())
    db.add(debt)
    db.flush()
    link_debt_payments(db, user.household_id)
    db.commit()
    return debt


@router.patch("/{debt_id}", response_model=DebtOut)
def update_debt(debt_id: int, body: DebtUpdate, user: CurrentUser, db: DbSession) -> Debt:
    debt = _get(db, user, debt_id)
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(debt, key, value)
    db.flush()
    link_debt_payments(db, user.household_id)
    db.commit()
    return debt


@router.delete("/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_debt(debt_id: int, user: CurrentUser, db: DbSession) -> None:
    debt = _get(db, user, debt_id)
    for tx in db.scalars(select(Transaction).where(Transaction.debt_id == debt.id)):
        tx.debt_id = None
    db.delete(debt)
    db.commit()
