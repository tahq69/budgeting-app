from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Household, User
from app.schemas import UserCreate, UserOut
from app.seed import create_user

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserOut])
def list_users(user: CurrentUser, db: DbSession) -> list[User]:
    return list(
        db.scalars(select(User).where(User.household_id == user.household_id).order_by(User.id))
    )


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def add_user(body: UserCreate, user: CurrentUser, db: DbSession) -> User:
    """Add another member (e.g. a partner) to the same household budget."""
    if db.scalar(select(User).where(User.username == body.username.strip().lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, tr("username_taken"))
    household = db.get(Household, user.household_id)
    new_user = create_user(db, household, body.username, body.password, body.display_name)
    db.commit()
    return new_user
