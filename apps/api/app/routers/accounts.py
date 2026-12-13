from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select, update

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Account, CategoryRule, Transaction, User
from app.schemas import AccountCreate, AccountOut, AccountUpdate

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


def _get(db: DbSession, user: User, account_id: int) -> Account:
    account = db.get(Account, account_id)
    if account is None or account.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("account_not_found"))
    return account


def _check_owner(db: DbSession, user: User, owner_user_id: int | None) -> None:
    if owner_user_id is None:
        return
    owner = db.get(User, owner_user_id)
    if owner is None or owner.household_id != user.household_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("unknown_owner"))


def _out(account: Account, movements: int) -> AccountOut:
    out = AccountOut.model_validate(account)
    out.balance_cents = account.opening_balance_cents + movements
    return out


@router.get("", response_model=list[AccountOut])
def list_accounts(user: CurrentUser, db: DbSession) -> list[AccountOut]:
    sums = dict(
        db.execute(
            select(
                Transaction.account_id, func.sum(Transaction.amount_cents - Transaction.fee_cents)
            )
            .where(Transaction.household_id == user.household_id)
            .group_by(Transaction.account_id)
        ).all()
    )
    accounts = db.scalars(
        select(Account).where(Account.household_id == user.household_id).order_by(Account.id)
    )
    return [_out(a, sums.get(a.id) or 0) for a in accounts]


@router.post("", response_model=AccountOut, status_code=status.HTTP_201_CREATED)
def create_account(body: AccountCreate, user: CurrentUser, db: DbSession) -> AccountOut:
    _check_owner(db, user, body.owner_user_id)
    if db.scalar(
        select(Account).where(Account.household_id == user.household_id, Account.name == body.name)
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, tr("account_exists"))
    account = Account(household_id=user.household_id, **body.model_dump())
    db.add(account)
    db.commit()
    return _out(account, 0)


@router.patch("/{account_id}", response_model=AccountOut)
def update_account(
    account_id: int, body: AccountUpdate, user: CurrentUser, db: DbSession
) -> AccountOut:
    account = _get(db, user, account_id)
    changes = body.model_dump(exclude_unset=True)
    if "owner_user_id" in changes:
        _check_owner(db, user, changes["owner_user_id"])
    for key, value in changes.items():
        setattr(account, key, value)
    db.commit()
    movements = db.scalar(
        select(func.sum(Transaction.amount_cents - Transaction.fee_cents)).where(
            Transaction.account_id == account.id
        )
    )
    return _out(account, movements or 0)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: int, user: CurrentUser, db: DbSession) -> None:
    account = _get(db, user, account_id)
    if db.scalar(select(func.count(Transaction.id)).where(Transaction.account_id == account.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, tr("account_has_transactions"))
    db.execute(
        update(CategoryRule)
        .where(CategoryRule.target_account_id == account.id)
        .values(target_account_id=None)
    )
    db.delete(account)
    db.commit()
