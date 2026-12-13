from datetime import date

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from app.deps import CurrentUser, DbSession
from app.models import Transaction
from app.routers.transactions import month_range
from app.schemas import CategoryTotal, MonthSummary

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/month", response_model=MonthSummary)
def month_summary(user: CurrentUser, db: DbSession, month: str | None = None) -> MonthSummary:
    """Income and spending for one month. Transfers between own accounts and loan principal
    are reported separately and never count as spending."""
    month = month or date.today().strftime("%Y-%m")
    start, end = month_range(month)
    base = [
        Transaction.household_id == user.household_id,
        Transaction.booked_on >= start,
        Transaction.booked_on < end,
    ]
    net = Transaction.amount_cents - Transaction.fee_cents
    not_principal = or_(Transaction.hint.is_(None), Transaction.hint != "loan_principal")
    regular = [*base, Transaction.transfer_id.is_(None), not_principal]

    def total(*conds) -> int:
        return db.scalar(select(func.coalesce(func.sum(net), 0)).where(*conds)) or 0

    income = total(*regular, net > 0)
    expense = -total(*regular, net < 0)
    principal = -total(*base, Transaction.hint == "loan_principal")
    transfers = total(*base, Transaction.transfer_id.is_not(None), net < 0)
    uncategorized = db.scalar(
        select(func.count(Transaction.id)).where(*regular, Transaction.category_id.is_(None))
    )
    rows = db.execute(
        select(Transaction.category_id, func.sum(net), func.count(Transaction.id))
        .where(*regular, net < 0)
        .group_by(Transaction.category_id)
        .order_by(func.sum(net))
    ).all()
    return MonthSummary(
        month=month,
        income_cents=income,
        expense_cents=expense,
        debt_principal_cents=principal,
        transfers_cents=-transfers,
        uncategorized_count=uncategorized or 0,
        by_category=[CategoryTotal(category_id=c, total_cents=-s, count=n) for c, s, n in rows],
    )
