from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Category, CategoryRule, Household, RuleAction, Transaction
from app.schemas import RuleApplyResult, RuleChanges, RuleCreate, RuleOut, TransactionOut
from app.seed import ensure_defaults
from app.services.matching import complete_one_sided_transfers, match_transfers
from app.services.rules import apply_rules
from app.services.savings import link_existing_transfers, valid_target

router = APIRouter(prefix="/api/rules", tags=["rules"])


@router.get("", response_model=list[RuleOut])
def list_rules(user: CurrentUser, db: DbSession) -> list[CategoryRule]:
    ensure_defaults(db, db.get(Household, user.household_id))
    db.commit()
    return list(
        db.scalars(
            select(CategoryRule)
            .where(CategoryRule.household_id == user.household_id)
            .order_by(CategoryRule.priority, CategoryRule.id)
        )
    )


@router.post("", response_model=RuleOut, status_code=status.HTTP_201_CREATED)
def create_rule(body: RuleCreate, user: CurrentUser, db: DbSession) -> CategoryRule:
    if body.action == RuleAction.category:
        cat = db.get(Category, body.category_id) if body.category_id else None
        if cat is None or cat.household_id != user.household_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("pick_category"))
    is_transfer = body.action == RuleAction.transfer
    if is_transfer and body.target_account_id is not None:
        if valid_target(db, user.household_id, body.target_account_id) is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("account_not_found"))
    rule = CategoryRule(
        household_id=user.household_id,
        **body.model_dump(exclude={"category_id", "target_account_id"}),
        category_id=None if is_transfer else body.category_id,
        target_account_id=body.target_account_id if is_transfer else None,
        priority=0,
    )
    rule.pattern = rule.pattern.strip().lower()
    db.add(rule)
    db.commit()
    return rule


@router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rule(rule_id: int, user: CurrentUser, db: DbSession) -> None:
    rule = db.get(CategoryRule, rule_id)
    if rule is None or rule.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("rule_not_found"))
    db.delete(rule)
    db.commit()


@router.post("/apply", response_model=RuleApplyResult)
def apply_all(user: CurrentUser, db: DbSession) -> RuleApplyResult:
    """Run the rules over every transaction whose category was not picked by hand (so a user rule
    beats an older or built-in one), give earlier transfers their savings-account leg when a rule
    now has a target, and report what each rule changed."""
    txs = db.scalars(
        select(Transaction).where(
            Transaction.household_id == user.household_id,
            Transaction.category_locked.is_(False),
            Transaction.transfer_id.is_(None),
        )
    )
    log: list[tuple[CategoryRule, Transaction]] = []
    stats = apply_rules(db, user.household_id, txs, log, recategorize=True)
    stats["transfers"] += link_existing_transfers(db, user.household_id, log)
    match_transfers(db, user.household_id)
    complete_one_sided_transfers(db, user.household_id)
    db.commit()
    by_rule: dict[int, RuleChanges] = {}
    for rule, tx in log:
        group = by_rule.setdefault(
            rule.id, RuleChanges(rule=RuleOut.model_validate(rule), transactions=[])
        )
        group.transactions.append(TransactionOut.model_validate(tx))
    for group in by_rule.values():
        group.transactions.sort(key=lambda t: t.booked_on, reverse=True)
    changes = sorted(by_rule.values(), key=lambda g: len(g.transactions), reverse=True)
    return RuleApplyResult(**stats, changes=changes)
