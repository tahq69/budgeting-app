from datetime import date

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from app.deps import CurrentUser, DbSession
from app.models import Account, AccountType, Transaction
from app.routers.transactions import month_range
from app.schemas import CategoryTotal, MonthSummary, SavingsMonth, SavingsPot, SavingsReport

router = APIRouter(prefix="/api/reports", tags=["reports"])

SAVINGS_TYPES = (AccountType.savings, AccountType.investment)


def _income_conds():
    """Income as the month summary counts it: no transfers, no loan principal, money in."""
    net = Transaction.amount_cents - Transaction.fee_cents
    not_principal = or_(Transaction.hint.is_(None), Transaction.hint != "loan_principal")
    return [Transaction.transfer_id.is_(None), not_principal, net > 0]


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
    pot_ids = select(Account.id).where(
        Account.household_id == user.household_id, Account.type.in_(SAVINGS_TYPES)
    )
    into_pots = [*base, Transaction.account_id.in_(pot_ids), Transaction.transfer_id.is_not(None)]
    saved = total(*into_pots, net > 0)
    withdrawn = -total(*into_pots, net < 0)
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
        savings_in_cents=saved,
        savings_out_cents=withdrawn,
        uncategorized_count=uncategorized or 0,
        by_category=[CategoryTotal(category_id=c, total_cents=-s, count=n) for c, s, n in rows],
    )


@router.get("/savings", response_model=list[SavingsPot])
def savings(user: CurrentUser, db: DbSession, year: int | None = None) -> list[SavingsPot]:
    """Savings and investment accounts: balance now, and what went in and out during `year`."""
    year = year or date.today().year
    net = Transaction.amount_cents - Transaction.fee_cents
    pots = []
    for account in db.scalars(
        select(Account)
        .where(
            Account.household_id == user.household_id,
            Account.type.in_(SAVINGS_TYPES),
            Account.is_archived.is_(False),
        )
        .order_by(Account.id)
    ):
        in_account = Transaction.account_id == account.id
        moved = Transaction.transfer_id.is_not(None)  # interest and tax are not payments in/out
        in_year = [
            in_account,
            Transaction.booked_on >= date(year, 1, 1),
            Transaction.booked_on < date(year + 1, 1, 1),
        ]

        def total(*conds) -> int:
            return db.scalar(select(func.coalesce(func.sum(net), 0)).where(*conds)) or 0

        pots.append(
            SavingsPot(
                account_id=account.id,
                name=account.name,
                type=account.type,
                balance_cents=account.opening_balance_cents + total(in_account),
                deposited_cents=total(*in_year, moved, net > 0),
                withdrawn_cents=-total(*in_year, moved, net < 0),
            )
        )
    return pots


@router.get("/savings/year", response_model=SavingsReport)
def savings_year(user: CurrentUser, db: DbSession, year: int | None = None) -> SavingsReport:
    """Per month of `year`: income, what went into savings pots (and into which), what came out."""
    year = year or date.today().year
    pots = savings(user, db, year)
    pot_ids = [p.account_id for p in pots]
    net = Transaction.amount_cents - Transaction.fee_cents
    month_col = func.strftime("%Y-%m", Transaction.booked_on)
    in_year = [
        Transaction.household_id == user.household_id,
        Transaction.booked_on >= date(year, 1, 1),
        Transaction.booked_on < date(year + 1, 1, 1),
    ]
    income = dict(
        db.execute(
            select(month_col, func.sum(net)).where(*in_year, *_income_conds()).group_by(month_col)
        ).all()
    )
    flows = db.execute(
        select(month_col, Transaction.account_id, net > 0, func.sum(net))
        .where(*in_year, Transaction.account_id.in_(pot_ids), Transaction.transfer_id.is_not(None))
        .group_by(month_col, Transaction.account_id, net > 0)
    ).all()
    months = {
        f"{year}-{m:02d}": SavingsMonth(
            month=f"{year}-{m:02d}",
            income_cents=income.get(f"{year}-{m:02d}") or 0,
            deposited_cents=0,
            withdrawn_cents=0,
            by_pot={},
        )
        for m in range(1, 13)
    }
    for month, account_id, is_in, total in flows:
        row = months[month]
        if is_in:
            row.deposited_cents += total
            row.by_pot[account_id] = row.by_pot.get(account_id, 0) + total
        else:
            row.withdrawn_cents -= total
    rows = list(months.values())
    return SavingsReport(
        year=year,
        income_cents=sum(r.income_cents for r in rows),
        deposited_cents=sum(r.deposited_cents for r in rows),
        withdrawn_cents=sum(r.withdrawn_cents for r in rows),
        months=rows,
        pots=pots,
    )
