"""Loan or leasing repayment schedule pasted from the lender (or a text file).

Only lines that contain a date are rows; headers (often broken over several lines when copied
from a PDF), totals ("Kopā") and blank lines are skipped. The cells after the date are split by
tabs or ";" if the line has them, else by runs of 2+ spaces, else by recognising amounts: an
amount always has two decimals and may group thousands with a space ("18 649.40"), so single
spaces between columns still work.

Which column holds what is the user's choice (`Columns`), pre-filled by `guess_columns`:

- balance: owed before the instalment (optional: worked out backwards from the principal),
- principal, interest,
- fees: any number of other charges (contract fee, VAT, insurance),
- total: the whole instalment (optional; without principal, principal = total - interest - fees).

Rows that pay nothing (the contract's start row of a leasing schedule) are dropped.

    Datums   Sākuma atlikums   Pamatsummas maksājums   Procentu maksājums   Kopējais ...
    06.01.2027   120 000.00   400.00   350.00   750.00
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from itertools import pairwise
from statistics import median

from app.i18n import tr
from app.importers.base import StatementError, to_cents

DATE = re.compile(r"(?<![\d.])(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)")
SPLIT = re.compile(r"\t|;")
WIDE = re.compile(r"\s{2,}")
AMOUNT = re.compile(
    r"-?(?:\d{1,3}(?:\.\d{3})+,\d{2}"  # 18.649,40
    r"|(?:\d{1,3}(?:[  ]\d{3})+|\d+)[.,]\d{2})(?!\d)"  # 18 649.40 / 649.40 / 649,40
)
MATCH_SHARE = 0.8  # share of rows a guessed relation must hold for


@dataclass
class TableRow:
    line: int
    due_on: date
    cells: list[str]


@dataclass
class Columns:
    """Which cell (0-based, after the date) holds what; None = not in the schedule."""

    balance: int | None = None
    principal: int | None = None
    interest: int | None = None
    total: int | None = None
    fees: list[int] = field(default_factory=list)


@dataclass
class ScheduleRow:
    due_on: date
    opening_balance_cents: int
    principal_cents: int
    interest_cents: int
    fee_cents: int = 0


def _is_amount(cell: str) -> bool:
    try:
        to_cents(cell)
    except StatementError:
        return False
    return True


def _cells(rest: str) -> list[str]:
    rest = rest.strip()
    if SPLIT.search(rest):
        parts = SPLIT.split(rest)
    elif WIDE.search(rest):
        parts = WIDE.split(rest)
    else:
        parts = AMOUNT.findall(rest) or rest.split()
    return [p.strip() for p in parts if p.strip()]


def read_table(text: str) -> list[TableRow]:
    """Every line with a date: the date and the cells after it, as written."""
    rows: list[TableRow] = []
    for line_no, line in enumerate(text.lstrip("﻿").splitlines(), start=1):
        m = DATE.search(line)
        if not m:
            continue
        day, month, year = (int(g) for g in m.groups())
        try:
            due = datetime(year, month, day).date()
        except ValueError as e:
            raise StatementError(tr("schedule_bad_line", line=line_no)) from e
        cells = _cells(line[m.end() :])
        if sum(_is_amount(c) for c in cells) >= 2:  # not a dated title line
            rows.append(TableRow(line_no, due, cells))
    if not rows:
        raise StatementError(tr("schedule_empty"))
    return rows


def _amount(row: TableRow, column: int | None) -> int:
    if column is None:
        return 0
    if column >= len(row.cells):
        raise StatementError(tr("schedule_bad_line", line=row.line))
    try:
        return to_cents(row.cells[column])
    except StatementError as e:
        raise StatementError(tr("schedule_bad_line", line=row.line)) from e


def _numbers(rows: list[TableRow]) -> list[list[int | None]]:
    """Column-wise cents; None where a cell is missing or not an amount."""
    width = max(len(r.cells) for r in rows)
    out: list[list[int | None]] = [[] for _ in range(width)]
    for r in rows:
        for c in range(width):
            try:
                out[c].append(to_cents(r.cells[c]) if c < len(r.cells) else None)
            except StatementError:
                out[c].append(None)
    return out


def _share(pairs: list[tuple[int | None, int | None]], tolerance: int) -> float:
    usable = [(a, b) for a, b in pairs if a is not None and b is not None]
    if not usable:
        return 0.0
    return sum(1 for a, b in usable if abs(a - b) <= tolerance) / len(usable)


def guess_columns(rows: list[TableRow]) -> Columns:
    """A first guess the user can correct: balance = the largest amounts that go down by another
    column each month (that column is the principal), total = the sum of the other payment
    columns, interest = the largest of what is left, fees = the rest when there is a total."""
    cols = _numbers(rows)
    numeric = [
        c for c, values in enumerate(cols) if sum(v is not None for v in values) >= 0.8 * len(rows)
    ]
    if not numeric:
        return Columns()

    def size(c: int) -> float:
        return median(abs(v) for v in cols[c] if v is not None)

    def going_down(c: int) -> bool:
        pairs = [(a, b) for a, b in pairwise(cols[c]) if a is not None and b is not None]
        return bool(pairs) and sum(b < a for a, b in pairs) >= MATCH_SHARE * len(pairs)

    def total_of(c: int, rest: list[int]) -> float:
        sums = [
            None if any(cols[o][i] is None for o in rest) else sum(cols[o][i] or 0 for o in rest)
            for i in range(len(rows))
        ]
        return _share(list(zip(cols[c], sums, strict=True)), len(rest))

    guess = Columns()
    others = list(numeric)
    # the balance: the largest amounts, going down each month by exactly another column
    largest = max(others, key=size)
    if going_down(largest):
        balance = cols[largest]
        drops = [(None if a is None or b is None else a - b) for a, b in pairwise(balance)]
        for c in sorted((o for o in others if o != largest), key=size, reverse=True):
            if _share(list(zip(drops, cols[c][:-1], strict=True)), 1) >= MATCH_SHARE:
                guess.balance, guess.principal = largest, c
                others.remove(largest)
                break
    # the total: the sum of all the other payment columns
    for c in sorted((o for o in others if o != guess.principal), key=size, reverse=True):
        rest = [o for o in others if o != c]
        if len(rest) >= 2 and total_of(c, rest) >= MATCH_SHARE:
            guess.total = c
            others = rest
            break
    if guess.principal is None and others:
        # interest shrinks with the balance; the principal is the largest of the rest
        shrinking = max(others, key=lambda c: (going_down(c), size(c))) if len(others) > 1 else None
        guess.principal = max((o for o in others if o != shrinking), key=size)
    left = [c for c in others if c != guess.principal]
    if left:
        guess.interest = max(left, key=lambda c: sum(abs(v or 0) for v in cols[c]))
        left.remove(guess.interest)
    if guess.total is not None:
        guess.fees = left  # the total is made of them too
    return guess


def build_rows(table: list[TableRow], columns: Columns) -> list[ScheduleRow]:
    if columns.principal is None and columns.total is None:
        raise StatementError(tr("schedule_needs_principal"))
    rows: list[ScheduleRow] = []
    balances: list[int | None] = []
    for r in table:
        interest = _amount(r, columns.interest)
        fees = sum(_amount(r, c) for c in columns.fees)
        if columns.principal is not None:
            principal = _amount(r, columns.principal)
        else:
            principal = _amount(r, columns.total) - interest - fees
        if principal == 0 and interest == 0 and fees == 0:
            continue  # the contract's start row, or a payment holiday
        rows.append(ScheduleRow(r.due_on, 0, principal, interest, fees))
        balances.append(_amount(r, columns.balance) if columns.balance is not None else None)
    if not rows:
        raise StatementError(tr("schedule_empty"))
    order = sorted(range(len(rows)), key=lambda i: rows[i].due_on)
    rows = [rows[i] for i in order]
    balances = [balances[i] for i in order]
    owed = 0
    for row, balance in zip(reversed(rows), reversed(balances), strict=True):
        owed += row.principal_cents
        row.opening_balance_cents = balance if balance is not None else owed
    return rows


def parse_schedule(text: str, columns: Columns | None = None) -> list[ScheduleRow]:
    table = read_table(text)
    return build_rows(table, columns or guess_columns(table))
