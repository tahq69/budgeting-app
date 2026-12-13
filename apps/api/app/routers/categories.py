from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select, update

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Category, CategoryRule, Household, Transaction, User
from app.schemas import CategoryCreate, CategoryOut, CategoryUpdate
from app.seed import ensure_defaults

router = APIRouter(prefix="/api/categories", tags=["categories"])


@router.get("", response_model=list[CategoryOut])
def list_categories(user: CurrentUser, db: DbSession) -> list[Category]:
    ensure_defaults(db, db.get(Household, user.household_id))
    db.commit()
    return list(
        db.scalars(
            select(Category)
            .where(Category.household_id == user.household_id)
            .order_by(Category.kind, Category.id)
        )
    )


@router.post("", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(body: CategoryCreate, user: CurrentUser, db: DbSession) -> Category:
    if body.parent_id is not None:
        parent = db.get(Category, body.parent_id)
        if parent is None or parent.household_id != user.household_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("unknown_parent"))
        if parent.kind != body.kind:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("kind_must_match_parent"))
    category = Category(household_id=user.household_id, **body.model_dump())
    category.name_ru = category.name_ru.strip()
    category.name_en = category.name_en.strip()
    if _conflict(db, category, category.name_ru, category.name_en):
        raise HTTPException(status.HTTP_409_CONFLICT, tr("category_exists"))
    db.add(category)
    db.commit()
    return category


def _get(db: DbSession, user: User, category_id: int) -> Category:
    cat = db.get(Category, category_id)
    if cat is None or cat.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("category_not_found"))
    return cat


def _conflict(db: DbSession, cat: Category, name_ru: str, name_en: str) -> bool:
    """A sibling (same parent) already has this Russian or English name."""
    return bool(
        db.scalar(
            select(Category.id).where(
                Category.household_id == cat.household_id,
                Category.parent_id.is_(None)
                if cat.parent_id is None
                else Category.parent_id == cat.parent_id,
                (func.lower(Category.name_ru) == name_ru.lower())
                | (func.lower(Category.name_en) == name_en.lower()),
                Category.id != cat.id,
            )
        )
    )


@router.patch("/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: int, body: CategoryUpdate, user: CurrentUser, db: DbSession
) -> Category:
    cat = _get(db, user, category_id)
    name_ru = body.name_ru.strip() if body.name_ru is not None else cat.name_ru
    name_en = body.name_en.strip() if body.name_en is not None else cat.name_en
    if (name_ru, name_en) != (cat.name_ru, cat.name_en):
        if _conflict(db, cat, name_ru, name_en):
            raise HTTPException(status.HTTP_409_CONFLICT, tr("category_exists"))
        cat.name_ru, cat.name_en = name_ru, name_en
    if "icon" in body.model_fields_set:
        cat.icon = body.icon
    db.commit()
    return cat


@router.get("/usage")
def category_usage(user: CurrentUser, db: DbSession) -> dict[int, int]:
    """How many transactions use each category (for the delete warning)."""
    rows = db.execute(
        select(Transaction.category_id, func.count(Transaction.id))
        .where(Transaction.household_id == user.household_id, Transaction.category_id.is_not(None))
        .group_by(Transaction.category_id)
    ).all()
    return {cid: n for cid, n in rows}


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category(category_id: int, user: CurrentUser, db: DbSession) -> None:
    """Delete a category and its sub-categories. Their transactions become uncategorised
    (rules may pick them up again) and rules pointing at them are removed."""
    cat = _get(db, user, category_id)
    ids = [cat.id, *db.scalars(select(Category.id).where(Category.parent_id == cat.id))]
    db.execute(
        update(Transaction)
        .where(Transaction.category_id.in_(ids))
        .values(category_id=None, category_locked=False)
    )
    for rule in db.scalars(select(CategoryRule).where(CategoryRule.category_id.in_(ids))):
        db.delete(rule)
    for child in db.scalars(select(Category).where(Category.parent_id == cat.id)):
        db.delete(child)
    db.flush()
    db.delete(cat)
    db.commit()
