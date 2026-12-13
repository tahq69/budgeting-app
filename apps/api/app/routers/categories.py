from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import Category, Household
from app.schemas import CategoryCreate, CategoryOut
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
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown parent")
        if parent.kind != body.kind:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Kind must match parent")
    category = Category(household_id=user.household_id, **body.model_dump())
    db.add(category)
    db.commit()
    return category
