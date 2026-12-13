"""Revolut account statement, CSV export (app: Statement -> Excel/CSV).

Columns: Type, Product, Started Date, Completed Date, Description, Amount, Fee, Currency, State,
Balance. Balance after a row = previous balance + Amount - Fee. Only COMPLETED rows move money.
"""

import csv
import io
from datetime import datetime

from app.i18n import tr
from app.importers.base import ParsedRow, ParsedStatement, StatementError, row_hash, to_cents

REQUIRED = {"Type", "Started Date", "Completed Date", "Description", "Amount", "Fee", "State"}


def looks_like(text: str) -> bool:
    header = text.lstrip("﻿").split("\n", 1)[0]
    return REQUIRED <= {h.strip() for h in header.split(",")}


def _dt(text: str) -> datetime:
    return datetime.strptime(text.strip(), "%Y-%m-%d %H:%M:%S")


def parse(text: str) -> ParsedStatement:
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿")))
    rows: list[ParsedRow] = []
    skipped = 0
    opening = None
    last_balance = None
    for line_no, rec in enumerate(reader, start=2):
        if (rec.get("State") or "").strip().upper() != "COMPLETED":
            skipped += 1
            continue
        try:
            completed = _dt(rec["Completed Date"])
            started = _dt(rec["Started Date"]) if rec.get("Started Date") else completed
        except ValueError as e:
            raise StatementError(tr("bad_date", line=line_no)) from e
        amount = to_cents(rec["Amount"])
        fee = to_cents(rec.get("Fee") or "0")
        balance = to_cents(rec["Balance"]) if rec.get("Balance") else None
        if opening is None and balance is not None:
            opening = balance - amount + fee
        if balance is not None:
            last_balance = balance
        description = (rec.get("Description") or "").strip()
        rows.append(
            ParsedRow(
                booked_on=completed.date(),
                occurred_at=started,
                amount_cents=amount,
                fee_cents=fee,
                currency=(rec.get("Currency") or "EUR").strip(),
                counterparty=description or None,
                description=f"{rec.get('Type', '').strip()}: {description}".strip(": "),
                external_id=row_hash(rec["Started Date"], description, amount, fee, balance),
                raw=dict(rec),
            )
        )
    return ParsedStatement(
        source="revolut_csv",
        institution="Revolut",
        rows=rows,
        opening_balance_cents=opening,
        closing_balance_cents=last_balance,
        skipped_rows=skipped,
    )
