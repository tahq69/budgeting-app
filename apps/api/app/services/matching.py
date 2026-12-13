"""Cross-account checks: pair transfers between own accounts, and link loan payments to debts."""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Account, AccountType, Category, Debt, Transaction, Transfer
from app.services.mirror import MIRROR

MAX_DAYS_APART = 4
TRANSFER_WORDS = (
    "starp saviem kontiem",  # Swedbank: payment between own accounts
    "krājrīk",  # Swedbank Krājrīks savings: top-ups, round-ups, payouts
    "krajrik",
    "top-up",
    "topup",
    "deposit",
    "transfer",
    "pārskaitījums",
    "parskaitijums",
    "iemaksa",
    "papildin",
    "own account",
)


def _day(tx: Transaction) -> date:
    return tx.occurred_at.date() if tx.occurred_at else tx.booked_on


def _mentions(tx: Transaction, account: Account) -> bool:
    text = f"{tx.counterparty or ''} {tx.description or ''}".lower()
    needles = [account.name.lower()]
    if account.institution:
        needles.append(account.institution.lower())
    if account.identifier:
        needles.append(account.identifier.lower().replace(" ", ""))
    return any(n and n in text for n in needles)


def _strong_link(out_tx: Transaction, in_tx: Transaction, accounts: dict[int, Account]) -> bool:
    """One side names the other account (e.g. Swedbank row says "Revolut**0032*")."""
    return _mentions(out_tx, accounts[in_tx.account_id]) or _mentions(
        in_tx, accounts[out_tx.account_id]
    )


def _weak_link(out_tx: Transaction, in_tx: Transaction, accounts: dict[int, Account]) -> bool:
    """The text only says it is some kind of transfer / deposit."""
    text = f"{out_tx.description} {in_tx.description}".lower()
    return any(w in text for w in TRANSFER_WORDS)


def match_transfers(db: Session, household_id: int) -> int:
    """Pair an outgoing transaction in one own account with the incoming one in another.

    Both must be for the same amount within a few days and look like a transfer (one mentions the
    other bank, or the text says deposit / top-up / transfer). Only unambiguous pairs are linked.
    Example: Swedbank card payment "Revolut**0032*" -400.00 and Revolut "Apple Pay deposit" +400.00.
    """
    accounts = {
        a.id: a for a in db.scalars(select(Account).where(Account.household_id == household_id))
    }
    free = list(
        db.scalars(
            select(Transaction).where(
                Transaction.household_id == household_id,
                Transaction.transfer_id.is_(None),
                Transaction.debt_id.is_(None),
                Transaction.category_locked.is_(False),
            )
        )
    )
    incoming: dict[int, list[Transaction]] = {}
    for tx in free:
        if tx.amount_cents > 0:
            incoming.setdefault(tx.amount_cents, []).append(tx)

    linked = 0
    used: set[int] = set()
    # Strong matches first, so a vague "deposit" can't steal a pair that names the other bank.
    for check in (_strong_link, _weak_link):
        for out_tx in sorted((t for t in free if t.amount_cents < 0), key=_day):
            if out_tx.transfer_id is not None:
                continue
            candidates = [
                t
                for t in incoming.get(-out_tx.amount_cents, [])
                if t.id not in used
                and t.account_id != out_tx.account_id
                and abs((_day(t) - _day(out_tx)).days) <= MAX_DAYS_APART
                and check(out_tx, t, accounts)
            ]
            if not candidates:
                continue
            candidates.sort(key=lambda t: abs((_day(t) - _day(out_tx)).days))
            best = candidates[0]
            if len(candidates) > 1 and _day(candidates[1]) == _day(best):
                continue  # ambiguous: leave for the user
            transfer = Transfer(household_id=household_id, matched_by="auto")
            db.add(transfer)
            db.flush()
            for tx in (out_tx, best):
                tx.transfer_id = transfer.id
                tx.category_id = None
            used.add(best.id)
            linked += 1
    db.flush()
    return linked


def _fits_second_leg(
    t: Transaction, source: Transaction, target_id: int | None, accounts: dict[int, Account]
) -> bool:
    if t.account_id == source.account_id:
        return False
    if abs((_day(t) - _day(source)).days) > MAX_DAYS_APART:
        return False
    if target_id is not None:
        return t.account_id == target_id
    if accounts[t.account_id].type in (AccountType.savings, AccountType.investment):
        return True
    if accounts[source.account_id].type in (AccountType.savings, AccountType.investment):
        return True
    out_tx, in_tx = (source, t) if source.amount_cents < 0 else (t, source)
    return _strong_link(out_tx, in_tx, accounts) or _weak_link(out_tx, in_tx, accounts)


def complete_one_sided_transfers(db: Session, household_id: int) -> int:
    """Join the two sides of a move between own accounts when one side is still alone.

    A rule (or a person) marks a payment as "to an own account" before the other account's
    statement is imported; a transfer rule may also have given it a mirror leg in a savings pot.
    When the other account's matching row (opposite amount, a few days apart) shows up, it
    becomes the second leg and any mirror leg is dropped, so nothing is counted twice. The other
    row may be free, or itself the only side of another rule/manual transfer (e.g. Krājrīks
    round-ups are marked by the same built-in rule in both statements); then the two transfers
    are merged. Without a mirror, one account must be a savings/investment account or the texts
    must look like a transfer (same checks as `match_transfers`). Ambiguous candidates are left
    alone.
    """
    accounts = {
        a.id: a for a in db.scalars(select(Account).where(Account.household_id == household_id))
    }
    # transfer id -> its legs, for every non-auto transfer
    groups: dict[int, list[Transaction]] = {}
    for leg in db.scalars(
        select(Transaction)
        .join(Transfer, Transfer.id == Transaction.transfer_id)
        .where(Transfer.household_id == household_id, Transfer.matched_by != "auto")
    ):
        groups.setdefault(leg.transfer_id, []).append(leg)

    def lone_leg(legs: list[Transaction]) -> Transaction | None:
        real = [t for t in legs if t.hint != MIRROR]
        return real[0] if len(real) == 1 else None

    # Rows that may become a second leg: free ones, and lone legs without a mirror.
    pool: list[Transaction] = [
        t
        for t in db.scalars(
            select(Transaction).where(
                Transaction.household_id == household_id,
                Transaction.transfer_id.is_(None),
                Transaction.debt_id.is_(None),
                Transaction.category_locked.is_(False),
            )
        )
        if t.hint != MIRROR
    ]
    pool += [legs[0] for legs in groups.values() if len(legs) == 1 and legs[0].hint != MIRROR]
    by_amount: dict[int, list[Transaction]] = {}
    for tx in pool:
        by_amount.setdefault(tx.amount_cents, []).append(tx)

    joined = 0
    used: set[int] = set()
    # Outgoing sides first, so a pair of two lone legs is handled once, from the paying side.
    order = sorted(groups.items(), key=lambda kv: (lone_leg(kv[1]) or kv[1][0]).amount_cents)
    for transfer_id, legs in order:
        source = lone_leg(legs)
        if source is None or source.id in used:
            continue
        mirrors = [t for t in legs if t.hint == MIRROR]
        target_id = mirrors[0].account_id if mirrors else None
        candidates = [
            t
            for t in by_amount.get(-source.amount_cents, [])
            if t.id not in used and _fits_second_leg(t, source, target_id, accounts)
        ]
        # Same text on both sides (Swedbank round-ups) settles ties between equal amounts.
        same_text = [t for t in candidates if t.description == source.description]
        if len(same_text) == 1:
            candidates = same_text
        if not candidates:
            continue
        candidates.sort(key=lambda t: abs((_day(t) - _day(source)).days))
        best = candidates[0]
        if len(candidates) > 1 and _day(candidates[1]) == _day(best):
            continue
        for mirror in mirrors:
            db.delete(mirror)
        old_transfer = best.transfer_id
        best.transfer_id = transfer_id
        best.category_id = None
        if old_transfer is not None:
            db.flush()
            db.delete(db.get(Transfer, old_transfer))
        used.update((source.id, best.id))
        joined += 1
    db.flush()
    return joined


def link_debt_payments(db: Session, household_id: int) -> int:
    """Attach loan principal/interest rows to the debt whose contract number they mention."""
    debts = {
        d.reference.strip().lower(): d
        for d in db.scalars(select(Debt).where(Debt.household_id == household_id))
        if d.reference
    }
    if not debts:
        return 0
    interest_cat = db.scalar(
        select(Category.id).where(
            Category.household_id == household_id, Category.name_ru == "Проценты по долгам"
        )
    )
    linked = 0
    rows = db.scalars(
        select(Transaction).where(
            Transaction.household_id == household_id,
            Transaction.debt_id.is_(None),
            Transaction.reference.is_not(None),
        )
    )
    for tx in rows:
        debt = debts.get((tx.reference or "").strip().lower())
        if debt is None:
            continue
        tx.debt_id = debt.id
        if tx.hint == "loan_interest" and not tx.category_locked:
            tx.category_id = interest_cat
        elif tx.hint == "loan_principal":
            tx.category_id = None
        linked += 1
    db.flush()
    return linked


def unknown_loan_references(db: Session, household_id: int) -> list[str]:
    """Loan contract numbers seen in statements that no debt has yet."""
    known = {
        (d.reference or "").strip().lower()
        for d in db.scalars(select(Debt).where(Debt.household_id == household_id))
    }
    refs = db.scalars(
        select(Transaction.reference)
        .where(
            Transaction.household_id == household_id,
            Transaction.hint == "loan_principal",
            Transaction.reference.is_not(None),
        )
        .distinct()
    )
    return sorted({r for r in refs if r and r.strip().lower() not in known})


def delete_orphan_transfers(db: Session, household_id: int) -> None:
    """Remove transfers that lost all their legs (after an import was undone)."""
    used = select(Transaction.transfer_id).where(Transaction.transfer_id.is_not(None))
    for transfer in db.scalars(
        select(Transfer).where(Transfer.household_id == household_id, Transfer.id.not_in(used))
    ):
        db.delete(transfer)
    db.flush()


__all__ = [
    "complete_one_sided_transfers",
    "delete_orphan_transfers",
    "link_debt_payments",
    "match_transfers",
    "unknown_loan_references",
]
