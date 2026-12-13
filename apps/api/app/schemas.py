from datetime import date

from pydantic import BaseModel, ConfigDict, Field

from app.models import AccountType, CategoryKind, DebtKind


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- auth / users -------------------------------------------------------------


class LoginIn(BaseModel):
    username: str
    password: str


class SetupIn(BaseModel):
    household_name: str = Field(min_length=1, max_length=100)
    username: str = Field(min_length=2, max_length=50, pattern=r"^[A-Za-z0-9_.-]+$")
    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=200)


class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=50, pattern=r"^[A-Za-z0-9_.-]+$")
    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=200)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=200)


class HouseholdOut(ORM):
    id: int
    name: str
    currency: str


class UserOut(ORM):
    id: int
    username: str
    display_name: str
    is_active: bool


class MeOut(BaseModel):
    user: UserOut
    household: HouseholdOut


class SetupStatus(BaseModel):
    needs_setup: bool


# --- accounts -----------------------------------------------------------------


class AccountBase(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    type: AccountType
    institution: str | None = Field(default=None, max_length=100)
    identifier: str | None = Field(default=None, max_length=64)
    currency: str = Field(default="EUR", min_length=3, max_length=3)
    owner_user_id: int | None = None
    opening_balance_cents: int = 0


class AccountCreate(AccountBase):
    pass


class AccountUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    type: AccountType | None = None
    institution: str | None = None
    identifier: str | None = None
    owner_user_id: int | None = None
    opening_balance_cents: int | None = None
    is_archived: bool | None = None


class AccountOut(ORM, AccountBase):
    id: int
    is_archived: bool
    balance_cents: int = 0


# --- categories ---------------------------------------------------------------


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    kind: CategoryKind
    parent_id: int | None = None
    icon: str | None = None


class CategoryOut(ORM):
    id: int
    name: str
    kind: CategoryKind
    parent_id: int | None
    icon: str | None


# --- debts --------------------------------------------------------------------


class DebtBase(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    kind: DebtKind
    lender: str | None = None
    reference: str | None = None
    original_amount_cents: int = Field(ge=0)
    current_balance_cents: int = Field(ge=0)
    balance_as_of: date
    annual_rate_pct: float = Field(default=0, ge=0, le=100)
    minimum_payment_cents: int = Field(default=0, ge=0)
    payment_day: int | None = Field(default=None, ge=1, le=31)


class DebtCreate(DebtBase):
    pass


class DebtUpdate(BaseModel):
    name: str | None = None
    kind: DebtKind | None = None
    lender: str | None = None
    reference: str | None = None
    original_amount_cents: int | None = Field(default=None, ge=0)
    current_balance_cents: int | None = Field(default=None, ge=0)
    balance_as_of: date | None = None
    annual_rate_pct: float | None = Field(default=None, ge=0, le=100)
    minimum_payment_cents: int | None = Field(default=None, ge=0)
    payment_day: int | None = Field(default=None, ge=1, le=31)
    is_closed: bool | None = None


class DebtOut(ORM, DebtBase):
    id: int
    is_closed: bool
