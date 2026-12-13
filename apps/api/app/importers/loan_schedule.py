"""Loan repayment schedule pasted from the internet bank (Swedbank "Maksājumu grafiks").

Rows of: due date, balance before the instalment, principal, interest, total (tab separated when
copied from the bank's table; ";" or runs of 2+ spaces are accepted too). Amounts may use a space
for thousands and a dot or comma for decimals. The header and the "Kopā" (total) row are skipped;
the columns are read by position.

    Datums   Sākuma atlikums   Pamatsummas maksājums   Procentu maksājums   Kopējais ...
    06.01.2027   120 000.00   400.00   350.00   750.00
"""

import re
from dataclasses import dataclass
from datetime import date, datetime

from app.i18n import tr
from app.importers.base import StatementError, to_cents

DATE = re.compile(r"^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b")
SPLIT = re.compile(r"\t|;|\s{2,}")


@dataclass
class ScheduleRow:
    due_on: date
    opening_balance_cents: int
    principal_cents: int
    interest_cents: int


def parse_schedule(text: str) -> list[ScheduleRow]:
    rows: list[ScheduleRow] = []
    for line_no, line in enumerate(text.lstrip("﻿").splitlines(), start=1):
        m = DATE.match(line)
        if not m:
            continue  # header, totals, blank lines
        cells = [c.strip() for c in SPLIT.split(line.strip()) if c.strip()]
        if len(cells) < 4:
            raise StatementError(tr("schedule_bad_line", line=line_no))
        day, month, year = (int(g) for g in m.groups())
        try:
            due = datetime(year, month, day).date()
        except ValueError as e:
            raise StatementError(tr("schedule_bad_line", line=line_no)) from e
        balance, principal, interest = (to_cents(c) for c in cells[1:4])
        rows.append(ScheduleRow(due, balance, principal, interest))
    if not rows:
        raise StatementError(tr("schedule_empty"))
    rows.sort(key=lambda r: r.due_on)
    return rows
