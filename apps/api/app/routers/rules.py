from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Category, CategoryRule, Household, RuleAction, Transaction
from app.schemas import RuleCreate, RuleOut
from app.seed import ensure_defaults
from app.services.rules import apply_rules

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
    rule = CategoryRule(
        household_id=user.household_id,
        **body.model_dump(exclude={"category_id"}),
        category_id=body.category_id if body.action == RuleAction.category else None,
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


@router.post("/apply")
def apply_all(user: CurrentUser, db: DbSession) -> dict[str, int]:
    """Run the rules over every transaction that still has no category."""
    txs = db.scalars(
        select(Transaction).where(
            Transaction.household_id == user.household_id,
            Transaction.category_id.is_(None),
            Transaction.transfer_id.is_(None),
        )
    )
    stats = apply_rules(db, user.household_id, txs)
    db.commit()
    return stats
