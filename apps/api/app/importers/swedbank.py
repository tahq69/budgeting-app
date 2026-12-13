"""Swedbank Latvia CSV export ("Konta izraksts" -> CSV).

Semicolon separated, decimal comma, a D/K column for the sign. Columns are fixed; the header is
in the language of the internet bank, so we read by position and only use the header to detect.

Row types: 10 opening balance, 20 transaction, 82 turnover, 86 closing balance.
"""

import csv
import io
import re
from datetime import date, datetime

from app.i18n import tr
from app.importers.base import ParsedRow, ParsedStatement, StatementError, row_hash, to_cents

HEADER_FIRST_CELLS = {"klienta konts", "client account", "счет клиента", "счёт клиента"}

ACCOUNT, ROW_TYPE, DATE, PARTY, DETAILS, AMOUNT, CURRENCY, DK, ARCHIVE, PAY_TYPE = range(10)

CARD_DATE = re.compile(r"\b\d{6}\*{6}\d{4}\s+(\d{2}\.\d{2}\.\d{4})")
LOAN_PRINCIPAL = re.compile(r"Aizdevuma pamatsumma:\s*(\S+)", re.I)
LOAN_INTEREST = re.compile(r"Uzkr[aā]tie procenti:\s*(\S+)", re.I)


def looks_like(text: str) -> bool:
    first = text.lstrip("﻿").split(";", 1)[0].strip().strip('"').lower()
    return first in HEADER_FIRST_CELLS


def _date(text: str) -> date:
    return datetime.strptime(text.strip(), "%d.%m.%Y").date()


def parse(text: str) -> ParsedStatement:
    reader = csv.reader(io.StringIO(text), delimiter=";")
    next(reader, None)  # header
    rows: list[ParsedRow] = []
    opening = closing = None
    iban = None
    for line_no, cells in enumerate(reader, start=2):
        if not cells or not any(cells):
            continue
        if len(cells) < 10:
            raise StatementError(tr("too_few_columns", line=line_no, found=len(cells)))
        iban = iban or cells[ACCOUNT].strip() or None
        row_type = cells[ROW_TYPE].strip()
        sign = -1 if cells[DK].strip().upper() == "D" else 1
        amount = sign * to_cents(cells[AMOUNT])
        if row_type == "10":
            opening = amount
            continue
        if row_type == "86":
            closing = amount
            continue
        if row_type != "20":
            continue

        details = cells[DETAILS].strip()
        pay_type = cells[PAY_TYPE].strip()
        occurred = None
        if m := CARD_DATE.search(details):
            occurred = datetime.strptime(m.group(1), "%d.%m.%Y")
        hint = reference = None
        if m := LOAN_PRINCIPAL.search(details):
            hint, reference = "loan_principal", m.group(1)
        elif m := LOAN_INTEREST.search(details):
            hint, reference = "loan_interest", m.group(1)

        # The archive code is shared by related rows (loan principal + interest, ATM withdrawal +
        # its fee), so add a hash of the row's content to keep each one unique but stable.
        external_id = f"{cells[ARCHIVE].strip()}:{row_hash(pay_type, details, amount)}"
        rows.append(
            ParsedRow(
                booked_on=_date(cells[DATE]),
                occurred_at=occurred,
                amount_cents=amount,
                currency=cells[CURRENCY].strip() or "EUR",
                counterparty=cells[PARTY].strip() or None,
                description=details,
                external_id=external_id,
                hint=hint,
                reference=reference,
                raw={"pay_type": pay_type, "archive": cells[ARCHIVE].strip(), "cells": cells[:12]},
            )
        )
    return ParsedStatement(
        source="swedbank_csv",
        institution="Swedbank",
        rows=rows,
        account_identifier=iban,
        opening_balance_cents=opening,
        closing_balance_cents=closing,
    )
