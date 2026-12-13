"""Data model.

Money is stored as integer cents (``amount_cents``) to avoid float rounding.
A negative amount is money leaving the account, a positive amount is money coming in.
"""

from datetime import UTC, date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class AccountType(StrEnum):
    checking = "checking"  # main bank account (Swedbank)
    card = "card"  # e-money / card account (Revolut)
    savings = "savings"  # savings (e.g. Swedbank Krājrīks)
    investment = "investment"
    cash = "cash"
    loan = "loan"  # a debt tracked as an account


class CategoryKind(StrEnum):
    expense = "expense"
    income = "income"


class DebtKind(StrEnum):
    loan = "loan"  # consumer or car loan
    mortgage = "mortgage"
    credit_card = "credit_card"
    leasing = "leasing"
    personal = "personal"  # owed to a person
    other = "other"


class Household(Base):
    """One shared budget. All data hangs off a household so both partners see the same numbers."""

    __tablename__ = "households"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    currency: Mapped[str] = mapped_column(String(3), default="EUR")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    users: Mapped[list["User"]] = relationship(back_populates="household")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"))
    username: Mapped[str] = mapped_column(String(50), unique=True)
    display_name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(100))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    household: Mapped[Household] = relationship(back_populates="users")


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    type: Mapped[AccountType] = mapped_column(Enum(AccountType, native_enum=False, length=20))
    institution: Mapped[str | None] = mapped_column(String(100))
    # IBAN or another identifier that statement files carry, used to route imports.
    identifier: Mapped[str | None] = mapped_column(String(64))
    currency: Mapped[str] = mapped_column(String(3), default="EUR")
    # Optional owner; None means the account is shared.
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    opening_balance_cents: Mapped[int] = mapped_column(Integer, default=0)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (UniqueConstraint("household_id", "name"),)


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id"))
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[CategoryKind] = mapped_column(Enum(CategoryKind, native_enum=False, length=20))
    icon: Mapped[str | None] = mapped_column(String(40))

    __table_args__ = (UniqueConstraint("household_id", "parent_id", "name"),)


class ImportBatch(Base):
    """One uploaded statement file. Lets an import be reviewed or undone as a whole."""

    __tablename__ = "import_batches"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    source: Mapped[str] = mapped_column(String(30))  # e.g. "swedbank_csv", "revolut_csv"
    filename: Mapped[str] = mapped_column(String(255))
    file_sha256: Mapped[str] = mapped_column(String(64))
    rows_total: Mapped[int] = mapped_column(Integer, default=0)
    rows_imported: Mapped[int] = mapped_column(Integer, default=0)
    rows_skipped: Mapped[int] = mapped_column(Integer, default=0)
    imported_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Transfer(Base):
    """Links the two sides of a move between own accounts (e.g. Swedbank -> Revolut top-up).

    Both legs stay as transactions, but reports skip them so the money is not counted as
    spending on one side and income on the other.
    """

    __tablename__ = "transfers"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    # "auto" when matched by the importer, "manual" when a user linked it.
    matched_by: Mapped[str] = mapped_column(String(10), default="manual")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), index=True)
    booked_on: Mapped[date] = mapped_column(Date, index=True)
    # When the purchase actually happened, if the statement says (card payments book later).
    occurred_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False))
    amount_cents: Mapped[int] = mapped_column(Integer)
    fee_cents: Mapped[int] = mapped_column(Integer, default=0)
    currency: Mapped[str] = mapped_column(String(3), default="EUR")
    counterparty: Mapped[str | None] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id"), index=True)
    transfer_id: Mapped[int | None] = mapped_column(ForeignKey("transfers.id"), index=True)
    debt_id: Mapped[int | None] = mapped_column(ForeignKey("debts.id"), index=True)
    import_batch_id: Mapped[int | None] = mapped_column(ForeignKey("import_batches.id"))
    # Stable key for de-duplication on re-import (bank archive code, or a hash of the row).
    external_id: Mapped[str | None] = mapped_column(String(128))
    raw: Mapped[str | None] = mapped_column(Text)  # original row as JSON, for debugging imports
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (UniqueConstraint("account_id", "external_id"),)


class Debt(Base):
    __tablename__ = "debts"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[DebtKind] = mapped_column(Enum(DebtKind, native_enum=False, length=20))
    lender: Mapped[str | None] = mapped_column(String(100))
    # Contract or reference number as it appears in bank statements, used to match payments.
    reference: Mapped[str | None] = mapped_column(String(100))
    original_amount_cents: Mapped[int] = mapped_column(Integer)
    current_balance_cents: Mapped[int] = mapped_column(Integer)
    balance_as_of: Mapped[date] = mapped_column(Date)
    annual_rate_pct: Mapped[float] = mapped_column(Numeric(6, 3), default=0)
    minimum_payment_cents: Mapped[int] = mapped_column(Integer, default=0)
    payment_day: Mapped[int | None] = mapped_column(Integer)  # day of month
    is_closed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
