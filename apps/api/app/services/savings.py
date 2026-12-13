"""Savings pots: own accounts without statements of their own (pension 3rd pillar, a child's
savings, a deposit account) that grow from transfers in the imported accounts.

When a transfer rule has a `target_account_id`, each matching payment gets a *mirror leg*: a
transaction in the target account with the opposite amount, in the same Transfer. The mirror has
`hint="mirror"` and no import batch; it lives and dies with the payment it mirrors.
"""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Account, CategoryRule, RuleAction, Transaction, Transfer
from app.services.mirror import MIRROR, add_mirror_leg
from app.services.rules import load_rules, rule_matches


def legs(db: Session, transfer_id: int) -> list[Transaction]:
    return list(db.scalars(select(Transaction).where(Transaction.transfer_id == transfer_id)))


def drop_lonely_mirrors(db: Session, household_id: int) -> None:
    """Delete mirror legs whose payment is gone (import undone, transfer unmarked)."""
    real = select(Transaction.transfer_id).where(
        Transaction.transfer_id.is_not(None),
        (Transaction.hint.is_(None)) | (Transaction.hint != MIRROR),
    )
    db.execute(
        delete(Transaction).where(
            Transaction.household_id == household_id,
            Transaction.hint == MIRROR,
            (Transaction.transfer_id.is_(None)) | (Transaction.transfer_id.not_in(real)),
        )
    )
    db.flush()


def valid_target(db: Session, household_id: int, account_id: int | None) -> Account | None:
    if account_id is None:
        return None
    account = db.get(Account, account_id)
    return account if account is not None and account.household_id == household_id else None


def link_existing_transfers(
    db: Session, household_id: int, log: list[tuple[CategoryRule, Transaction]] | None = None
) -> int:
    """Give one-leg transfers (marked earlier, before the rule had a target) their mirror leg
    when a transfer rule with a target account matches them. Returns how many were linked."""
    rules = [
        r
        for r in load_rules(db, household_id)
        if r.action == RuleAction.transfer and r.target_account_id is not None
    ]
    if not rules:
        return 0
    linked = 0
    one_leg = db.scalars(
        select(Transfer).where(Transfer.household_id == household_id, Transfer.matched_by != "auto")
    )
    for transfer in one_leg:
        tx_legs = legs(db, transfer.id)
        if len(tx_legs) != 1 or tx_legs[0].hint == MIRROR:
            continue
        tx = tx_legs[0]
        rule = next((r for r in rules if rule_matches(r, tx)), None)
        if rule is None or rule.target_account_id == tx.account_id:
            continue
        add_mirror_leg(db, tx, rule.target_account_id)
        linked += 1
        if log is not None:
            log.append((rule, tx))
    db.flush()
    return linked
