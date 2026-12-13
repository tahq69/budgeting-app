import re
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import (
    Account,
    AccountType,
    Category,
    CategoryRule,
    RuleAction,
    RuleDirection,
    Transaction,
    Transfer,
    User,
)
from app.schemas import TransactionOut, TransactionPage, TransactionUpdate, TransferLink
from app.services.mirror import MIRROR, add_mirror_leg
from app.services.rules import apply_rules
from app.services.savings import link_existing_transfers, valid_target

router = APIRouter(prefix="/api", tags=["transactions"])

Kind = Literal["all", "spending", "income", "transfers", "savings", "debt"]
POT_TYPES = (AccountType.savings, AccountType.investment)


def month_range(month: str) -> tuple[date, date]:
    try:
        year, mon = (int(p) for p in month.split("-"))
        start = date(year, mon, 1)
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("bad_month")) from e
    end = date(year + (mon == 12), mon % 12 + 1, 1)
    return start, end


def _get(db: DbSession, user: User, tx_id: int) -> Transaction:
    tx = db.get(Transaction, tx_id)
    if tx is None or tx.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("transaction_not_found"))
    return tx


@router.get("/transactions", response_model=TransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    month: str | None = None,
    account_id: int | None = None,
    category_id: int | None = None,
    debt_id: int | None = None,
    uncategorized: bool = False,
    kind: Kind = "all",
    q: str | None = None,
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
) -> TransactionPage:
    conds = [Transaction.household_id == user.household_id]
    if month:
        start, end = month_range(month)
        conds += [Transaction.booked_on >= start, Transaction.booked_on < end]
    if account_id:
        conds.append(Transaction.account_id == account_id)
    if category_id:
        children = select(Category.id).where(Category.parent_id == category_id)
        conds.append(
            or_(Transaction.category_id == category_id, Transaction.category_id.in_(children))
        )
    if debt_id:
        conds.append(Transaction.debt_id == debt_id)
    not_transfer = Transaction.transfer_id.is_(None)
    not_principal = or_(Transaction.hint.is_(None), Transaction.hint != "loan_principal")
    if uncategorized:
        conds += [Transaction.category_id.is_(None), not_transfer, not_principal]
    if kind == "spending":
        conds += [Transaction.amount_cents < 0, not_transfer, not_principal]
    elif kind == "income":
        conds += [Transaction.amount_cents > 0, not_transfer]
    elif kind == "transfers":
        conds.append(Transaction.transfer_id.is_not(None))
    elif kind == "savings":
        # Transfers to or from a savings pot; without an account filter only the side outside
        # the pots, so each move is listed once.
        pots = select(Account.id).where(
            Account.household_id == user.household_id, Account.type.in_(POT_TYPES)
        )
        touching_pot = select(Transaction.transfer_id).where(
            Transaction.transfer_id.is_not(None), Transaction.account_id.in_(pots)
        )
        conds.append(Transaction.transfer_id.in_(touching_pot))
        if not account_id:
            conds.append(Transaction.account_id.not_in(pots))
    elif kind == "debt":
        conds.append(Transaction.debt_id.is_not(None))
    if q:
        like = f"%{q.strip().lower()}%"
        conds.append(
            or_(
                func.lower(Transaction.description).like(like),
                func.lower(Transaction.counterparty).like(like),
                func.lower(Transaction.note).like(like),
            )
        )

    net = Transaction.amount_cents - Transaction.fee_cents
    total, sum_in, sum_out = db.execute(
        select(
            func.count(Transaction.id),
            func.coalesce(func.sum(case((net > 0, net), else_=0)), 0),
            func.coalesce(func.sum(case((net < 0, net), else_=0)), 0),
        ).where(*conds)
    ).one()
    items = db.scalars(
        select(Transaction)
        .where(*conds)
        .order_by(Transaction.booked_on.desc(), Transaction.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return TransactionPage(
        items=with_other_side(db, list(items)),
        total=total,
        sum_in_cents=sum_in,
        sum_out_cents=sum_out,
    )


class TransactionUpdateResult(BaseModel):
    transaction: TransactionOut
    similar_updated: int = 0


@router.patch("/transactions/{tx_id}", response_model=TransactionUpdateResult)
def update_transaction(
    tx_id: int, body: TransactionUpdate, user: CurrentUser, db: DbSession
) -> TransactionUpdateResult:
    tx = _get(db, user, tx_id)
    if tx.hint == MIRROR:
        raise HTTPException(status.HTTP_409_CONFLICT, tr("mirror_readonly"))
    fields = body.model_fields_set
    similar = 0
    target = None
    if body.is_transfer is True and body.transfer_account_id is not None:
        target = valid_target(db, user.household_id, body.transfer_account_id)
        if target is None or target.id == tx.account_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("account_not_found"))

    if body.is_transfer is True and tx.transfer_id is None:
        transfer = Transfer(household_id=user.household_id, matched_by="manual")
        db.add(transfer)
        db.flush()
        tx.transfer_id = transfer.id
        tx.category_id = None
        tx.category_locked = True
        if target is not None:
            add_mirror_leg(db, tx, target.id)
    elif body.is_transfer is True and target is not None:
        # Already a transfer, e.g. marked by a built-in rule: point it at a savings pot.
        legs = list(
            db.scalars(select(Transaction).where(Transaction.transfer_id == tx.transfer_id))
        )
        if len(legs) > 1:
            raise HTTPException(status.HTTP_409_CONFLICT, tr("transfer_has_other_side"))
        add_mirror_leg(db, tx, target.id)
    elif body.is_transfer is False and tx.transfer_id is not None:
        _unlink(db, tx.transfer_id)
        tx.category_locked = True

    if "category_id" in fields:
        if body.category_id is not None:
            cat = db.get(Category, body.category_id)
            if cat is None or cat.household_id != user.household_id:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("unknown_category"))
            if tx.transfer_id is not None:
                _unlink(db, tx.transfer_id)
        tx.category_id = body.category_id
        tx.category_locked = body.category_id is not None

    if "note" in fields:
        tx.note = body.note

    remember_transfer = body.is_transfer is True and tx.transfer_id is not None
    if body.create_rule and (tx.category_id is not None or remember_transfer):
        pattern = rule_pattern(tx, transfer=remember_transfer)
        if len(pattern) >= 2:
            db.add(
                CategoryRule(
                    household_id=user.household_id,
                    pattern=pattern,
                    direction=RuleDirection.out if tx.amount_cents < 0 else RuleDirection.income,
                    action=RuleAction.transfer if remember_transfer else RuleAction.category,
                    category_id=None if remember_transfer else tx.category_id,
                    target_account_id=target.id if remember_transfer and target else None,
                    priority=0,
                )
            )
            db.flush()
            others = db.scalars(
                select(Transaction).where(
                    Transaction.household_id == user.household_id,
                    Transaction.category_id.is_(None),
                    Transaction.transfer_id.is_(None),
                    Transaction.id != tx.id,
                )
            )
            stats = apply_rules(db, user.household_id, others)
            similar = stats["categorized"] + stats["transfers"]
            if target is not None:  # earlier transfers of this payee get their pot side too
                similar += link_existing_transfers(db, user.household_id)

    db.commit()
    return TransactionUpdateResult(
        transaction=with_other_side(db, [tx])[0], similar_updated=similar
    )


def with_other_side(db: Session, txs: list[Transaction]) -> list[TransactionOut]:
    """Add the account of each transfer's other side, so the list can say where money went."""
    transfer_ids = {t.transfer_id for t in txs if t.transfer_id is not None}
    legs: dict[int, list[tuple[int, int]]] = {}
    if transfer_ids:
        rows = db.execute(
            select(Transaction.transfer_id, Transaction.id, Transaction.account_id).where(
                Transaction.transfer_id.in_(transfer_ids)
            )
        )
        for transfer_id, tx_id, account_id in rows:
            legs.setdefault(transfer_id, []).append((tx_id, account_id))
    out = []
    for t in txs:
        other = next(
            (a for i, a in legs.get(t.transfer_id, []) if i != t.id and a != t.account_id), None
        )
        out.append(TransactionOut.model_validate(t).model_copy(update={"other_account_id": other}))
    return out


def rule_pattern(tx: Transaction, transfer: bool = False) -> str:
    """Text for a rule "always like this one": the counterparty, or else the longest part of the
    description without digits, so contract numbers and dates don't stop it matching the next
    payment ("Regulārais ieguldījums fondā 12345678 … SWEDBANK PENSIJU PLĀNS" -> "swedbank
    pensiju plāns dinamika"). For a transfer to an own account the description comes first: there
    the counterparty is usually the account holder, whose name is on many unrelated rows."""
    counterparty = (tx.counterparty or "").strip()
    text = (tx.description or "").strip()
    parts = [p.strip(" -/:,.") for p in re.split(r"\S*\d\S*", text)]
    best = max(parts, key=len, default="")
    from_text = best if len(best) >= 4 else text
    if counterparty and not (transfer and len(from_text) >= 8):
        return counterparty.lower()
    return from_text.lower()


def _unlink(db: DbSession, transfer_id: int) -> None:
    """Undo a transfer: its legs become ordinary transactions again; mirror legs are deleted."""
    for leg in db.scalars(select(Transaction).where(Transaction.transfer_id == transfer_id)):
        if leg.hint == MIRROR:
            db.delete(leg)
        else:
            leg.transfer_id = None
    transfer = db.get(Transfer, transfer_id)
    if transfer is not None:
        db.delete(transfer)
    db.flush()


@router.post("/transfers", status_code=status.HTTP_201_CREATED)
def link_transfer(body: TransferLink, user: CurrentUser, db: DbSession) -> dict[str, int]:
    """Link two transactions as one move between own accounts."""
    a, b = (_get(db, user, i) for i in body.transaction_ids)
    if a.account_id == b.account_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("pick_two_accounts"))
    for tx in (a, b):
        if tx.transfer_id is not None:
            _unlink(db, tx.transfer_id)
    transfer = Transfer(household_id=user.household_id, matched_by="manual")
    db.add(transfer)
    db.flush()
    for tx in (a, b):
        tx.transfer_id = transfer.id
        tx.category_id = None
        tx.category_locked = True
    db.commit()
    return {"id": transfer.id}


@router.delete("/transfers/{transfer_id}", status_code=status.HTTP_204_NO_CONTENT)
def unlink_transfer(transfer_id: int, user: CurrentUser, db: DbSession) -> None:
    transfer = db.get(Transfer, transfer_id)
    if transfer is None or transfer.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("transfer_not_found"))
    for leg in db.scalars(select(Transaction).where(Transaction.transfer_id == transfer_id)):
        leg.category_locked = True
    _unlink(db, transfer_id)
    db.commit()
