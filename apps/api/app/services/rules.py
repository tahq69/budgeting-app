from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CategoryRule, RuleAction, RuleDirection, RuleMatch, Transaction, Transfer
from app.services.mirror import add_mirror_leg


def tx_text(tx: Transaction) -> str:
    return f"{tx.counterparty or ''} {tx.description or ''}".lower()


def rule_matches(rule: CategoryRule, tx: Transaction) -> bool:
    if rule.direction == RuleDirection.out and tx.amount_cents >= 0:
        return False
    if rule.direction == RuleDirection.income and tx.amount_cents <= 0:
        return False
    pattern = rule.pattern.lower().strip()
    if rule.match_type == RuleMatch.equals:
        return pattern in (
            (tx.counterparty or "").lower().strip(),
            (tx.description or "").lower().strip(),
        )
    return pattern in tx_text(tx)


def load_rules(db: Session, household_id: int) -> list[CategoryRule]:
    return list(
        db.scalars(
            select(CategoryRule)
            .where(CategoryRule.household_id == household_id)
            .order_by(CategoryRule.priority, CategoryRule.id)
        )
    )


def apply_rules(
    db: Session,
    household_id: int,
    transactions: Iterable[Transaction],
    log: list[tuple[CategoryRule, Transaction]] | None = None,
    recategorize: bool = False,
) -> dict[str, int]:
    """Categorise transactions that have no category yet and are not transfers or debt payments.

    The first matching rule wins. Categories picked by hand are never touched. With
    `recategorize`, categories that earlier rules set are re-evaluated too, so a new rule of the
    user's beats an older or built-in one. Pass `log` to get every (rule, transaction) pair that
    was changed.
    """
    rules = load_rules(db, household_id)
    stats = {"categorized": 0, "transfers": 0}
    for tx in transactions:
        if tx.category_locked or tx.transfer_id or tx.hint == "loan_principal":
            continue
        if tx.category_id and not recategorize:
            continue
        for rule in rules:
            if not rule_matches(rule, tx):
                continue
            if rule.action == RuleAction.category and rule.category_id == tx.category_id:
                break  # already right
            if rule.action == RuleAction.transfer:
                tx.category_id = None
                transfer = Transfer(household_id=household_id, matched_by="rule")
                db.add(transfer)
                db.flush()
                tx.transfer_id = transfer.id
                stats["transfers"] += 1
                if rule.target_account_id and rule.target_account_id != tx.account_id:
                    add_mirror_leg(db, tx, rule.target_account_id)
            elif rule.category_id:
                tx.category_id = rule.category_id
                stats["categorized"] += 1
            else:
                break
            if log is not None:
                log.append((rule, tx))
            break
    db.flush()
    return stats
