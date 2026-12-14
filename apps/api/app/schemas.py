from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models import (
    AccountType,
    CategoryKind,
    DebtKind,
    RuleAction,
    RuleDirection,
    RuleMatch,
)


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
    name_ru: str = Field(min_length=1, max_length=100)
    name_en: str = Field(min_length=1, max_length=100)
    kind: CategoryKind
    parent_id: int | None = None
    icon: str | None = None


class CategoryUpdate(BaseModel):
    name_ru: str | None = Field(default=None, min_length=1, max_length=100)
    name_en: str | None = Field(default=None, min_length=1, max_length=100)
    icon: str | None = None


class CategoryOut(ORM):
    id: int
    name_ru: str
    name_en: str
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
    # Balance today: the "as of" balance minus principal paid by linked bank rows since then.
    estimated_balance_cents: int | None = None
    # The lender's repayment schedule, when one was imported.
    schedule_rows: int = 0
    schedule_end: date | None = None


class ScheduleColumns(BaseModel):
    """Which cell (0-based, after the date) holds what; null = not in the schedule."""

    balance: int | None = Field(default=None, ge=0, le=50)
    principal: int | None = Field(default=None, ge=0, le=50)
    interest: int | None = Field(default=None, ge=0, le=50)
    total: int | None = Field(default=None, ge=0, le=50)
    fees: list[int] = Field(default_factory=list, max_length=50)


class ScheduleImport(BaseModel):
    text: str = Field(min_length=1, max_length=1_000_000)
    # Omitted: the server's guess (what the preview suggests).
    columns: ScheduleColumns | None = None


class SchedulePreviewIn(BaseModel):
    text: str = Field(min_length=1, max_length=1_000_000)


class SchedulePreviewRow(BaseModel):
    line: int
    due_on: date
    cells: list[str]


class SchedulePreview(BaseModel):
    width: int  # cells per row (the widest row)
    rows: list[SchedulePreviewRow]
    guess: ScheduleColumns


class ScheduleEntryOut(ORM):
    due_on: date
    opening_balance_cents: int
    principal_cents: int
    interest_cents: int
    fee_cents: int


class ScheduleImportResult(BaseModel):
    debt: "DebtOut"
    rows: int
    first_due: date
    last_due: date
    total_interest_cents: int


PayoffStrategy = Literal["minimum", "snowball", "avalanche"]


class PayoffSettings(BaseModel):
    extra_cents: int = Field(default=0, ge=0, le=100_000_000)
    strategy: PayoffStrategy = "avalanche"
    # where "minimum" puts the extra; None = the highest rate (the response gives the one used)
    extra_debt_id: int | None = None


class PayoffDebt(BaseModel):
    id: int
    name: str
    balance_cents: int
    annual_rate_pct: float
    minimum_payment_cents: int


class PayoffDebtOutcome(BaseModel):
    debt_id: int
    order: int
    payoff_month: str | None
    interest_cents: int


class PayoffStrategyResult(BaseModel):
    strategy: Literal["baseline"] | PayoffStrategy  # baseline: minimums only, no extra
    months: int | None
    debt_free_month: str | None
    total_interest_cents: int
    total_paid_cents: int
    debts: list[PayoffDebtOutcome]
    balances: list[int]
    payments: list[int]
    interest: list[int]


class PayoffPlan(PayoffSettings):
    start_month: str  # month of the first planned payment, "YYYY-MM"
    monthly_payment_cents: int  # minimums + extra
    debts: list[PayoffDebt]
    strategies: list[PayoffStrategyResult]


# --- imports ------------------------------------------------------------------


class ImportPreview(BaseModel):
    source: str
    institution: str
    account_identifier: str | None
    period_start: date | None
    period_end: date | None
    rows: int
    rows_new: int | None  # None until an account is known
    rows_ignored: int
    opening_balance_cents: int | None
    closing_balance_cents: int | None
    suggested_account_id: int | None


class ImportResultOut(BaseModel):
    batch_id: int
    rows_total: int
    rows_imported: int
    rows_duplicate: int
    rows_ignored: int
    categorized: int
    transfers_matched: int
    transfers_by_rule: int
    debt_payments_linked: int
    uncategorized: int
    opening_balance_set: bool
    statement_closing_cents: int | None
    account_balance_cents: int
    unknown_loans: list[str]


class ImportBatchOut(ORM):
    id: int
    account_id: int
    source: str
    filename: str
    rows_total: int
    rows_imported: int
    rows_skipped: int
    created_at: datetime


# --- transactions -------------------------------------------------------------


class TransactionOut(ORM):
    id: int
    account_id: int
    booked_on: date
    occurred_at: datetime | None
    amount_cents: int
    fee_cents: int
    currency: str
    counterparty: str | None
    description: str
    note: str | None
    category_id: int | None
    category_locked: bool
    transfer_id: int | None
    debt_id: int | None
    hint: str | None
    reference: str | None
    # For a transfer: the own account of its other side (None while it has only one side).
    other_account_id: int | None = None


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    total: int
    sum_in_cents: int
    sum_out_cents: int


class TransactionUpdate(BaseModel):
    category_id: int | None = None
    note: str | None = None
    # Also create a rule "counterparty -> this category" and apply it to similar transactions.
    create_rule: bool = False
    # Mark as a move to an own account (not spending), or undo that.
    is_transfer: bool | None = None
    # With is_transfer: the own account the money went to (adds a mirror leg there).
    transfer_account_id: int | None = None


class TransferLink(BaseModel):
    transaction_ids: list[int] = Field(min_length=2, max_length=2)


# --- rules --------------------------------------------------------------------


class RuleCreate(BaseModel):
    pattern: str = Field(min_length=2, max_length=200)
    match_type: RuleMatch = RuleMatch.contains
    direction: RuleDirection = RuleDirection.any
    action: RuleAction = RuleAction.category
    category_id: int | None = None
    target_account_id: int | None = None


class RuleOut(ORM):
    id: int
    pattern: str
    match_type: RuleMatch
    direction: RuleDirection
    action: RuleAction
    category_id: int | None
    target_account_id: int | None
    priority: int
    is_default: bool


class RuleChanges(BaseModel):
    """The transactions one rule changed during "apply rules"."""

    rule: RuleOut
    transactions: list[TransactionOut]


class RuleApplyResult(BaseModel):
    categorized: int
    transfers: int
    changes: list[RuleChanges]


class SavingsPot(BaseModel):
    account_id: int
    name: str
    type: AccountType
    balance_cents: int
    deposited_cents: int  # paid in during the year
    withdrawn_cents: int  # taken out during the year (positive number)


class SavingsMonth(BaseModel):
    month: str  # YYYY-MM
    income_cents: int
    deposited_cents: int  # into savings pots, all pots together
    withdrawn_cents: int  # out of savings pots (positive number)
    by_pot: dict[int, int]  # account_id -> deposited


class SavingsReport(BaseModel):
    year: int
    income_cents: int
    deposited_cents: int
    withdrawn_cents: int
    months: list[SavingsMonth]
    pots: list[SavingsPot]


# --- reports ------------------------------------------------------------------


class CategoryTotal(BaseModel):
    category_id: int | None
    total_cents: int
    count: int


class MonthSummary(BaseModel):
    month: str  # YYYY-MM
    income_cents: int
    expense_cents: int  # positive number
    debt_principal_cents: int
    transfers_cents: int
    savings_in_cents: int  # moved into savings/investment accounts (pots)
    savings_out_cents: int  # taken back out of them (positive number)
    uncategorized_count: int
    by_category: list[CategoryTotal]
