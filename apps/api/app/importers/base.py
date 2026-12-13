import hashlib
import json
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from app.i18n import tr


class StatementError(ValueError):
    """The file is not a statement we can read. The message is shown to the user."""


@dataclass
class ParsedRow:
    booked_on: date
    amount_cents: int  # negative = money out
    description: str
    external_id: str  # stable across re-imports of the same row
    counterparty: str | None = None
    occurred_at: datetime | None = None
    fee_cents: int = 0
    currency: str = "EUR"
    # Bank-specific meaning the generic code can use, e.g. "loan_principal" / "loan_interest".
    hint: str | None = None
    reference: str | None = None  # e.g. loan contract number
    raw: dict = field(default_factory=dict)

    @property
    def raw_json(self) -> str:
        return json.dumps(self.raw, ensure_ascii=False)


@dataclass
class ParsedStatement:
    source: str  # "swedbank_csv" | "revolut_csv" | "swedbank_life_xls"
    institution: str
    rows: list[ParsedRow]
    account_identifier: str | None = None  # IBAN when the file says
    opening_balance_cents: int | None = None
    closing_balance_cents: int | None = None
    skipped_rows: int = 0  # rows we intentionally ignore (reverted, pending, …)

    @property
    def period(self) -> tuple[date, date] | None:
        if not self.rows:
            return None
        days = [r.booked_on for r in self.rows]
        return min(days), max(days)


def to_cents(text: str) -> int:
    """'1 453,40' / '-61.69' / '0,95' -> cents."""
    cleaned = text.replace(" ", "").replace(" ", "").replace(",", ".")
    try:
        return int((Decimal(cleaned) * 100).to_integral_value())
    except InvalidOperation as e:
        raise StatementError(tr("bad_amount", value=repr(text))) from e


def row_hash(*parts: object) -> str:
    return hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:16]


def decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1257"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise StatementError(tr("file_unknown_encoding"))
