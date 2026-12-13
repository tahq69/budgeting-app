from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import func, select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.models import Household, User
from app.schemas import LoginIn, MeOut, PasswordChange, SetupIn, SetupStatus
from app.security import hash_password, verify_password
from app.seed import create_household, create_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _me(db: DbSession, user: User) -> MeOut:
    household = db.get(Household, user.household_id)
    return MeOut.model_validate({"user": user, "household": household}, from_attributes=True)


@router.get("/setup", response_model=SetupStatus)
def setup_status(db: DbSession) -> SetupStatus:
    return SetupStatus(needs_setup=db.scalar(select(func.count(User.id))) == 0)


@router.post("/setup", response_model=MeOut, status_code=status.HTTP_201_CREATED)
def setup(body: SetupIn, request: Request, db: DbSession) -> MeOut:
    """First run only: create the household and its first user, then log them in."""
    if db.scalar(select(func.count(User.id))):
        raise HTTPException(status.HTTP_409_CONFLICT, tr("already_set_up"))
    household = create_household(db, body.household_name)
    user = create_user(db, household, body.username, body.password, body.display_name)
    db.commit()
    request.session["user_id"] = user.id
    return _me(db, user)


@router.post("/login", response_model=MeOut)
def login(body: LoginIn, request: Request, db: DbSession) -> MeOut:
    user = db.scalar(select(User).where(User.username == body.username.strip().lower()))
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, tr("invalid_login"))
    request.session.clear()
    request.session["user_id"] = user.id
    return _me(db, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request) -> None:
    request.session.clear()


@router.get("/me", response_model=MeOut)
def me(user: CurrentUser, db: DbSession) -> MeOut:
    return _me(db, user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(body: PasswordChange, user: CurrentUser, db: DbSession) -> None:
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, tr("wrong_password"))
    user.password_hash = hash_password(body.new_password)
    db.commit()
