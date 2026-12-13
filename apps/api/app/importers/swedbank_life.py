"""Swedbank Life Insurance investment policy statement (.xls, e.g. "Uzkrājums bērna nākotnei").

An Excel 97 sheet, one row per fund per event. Columns: date, event, fund, NAV, unit price,
change in units, change in value, contract cash flow, units after. Only the rows with a contract
cash flow move money in or out of the policy: "Iemaksa" (payment in, the other side of the
bank's "Apdrošināšanas maksājums"), and the monthly fees (insurance, administration, guarantee),
which come as one summary row each with an empty fund. The per-fund rows (the fee split per
fund, "Prēmiju novirzīšana vērtspapīru iegādei" = buying units) do not change the cash balance:
they are kept in the summary row's raw data and otherwise skipped.
"""

from collections import Counter
from datetime import date, datetime
from decimal import Decimal

import xlrd

from app.i18n import tr
from app.importers.base import ParsedRow, ParsedStatement, StatementError, row_hash

INSTITUTION = "Swedbank Life Insurance"
HEADER = ("datums", "transakcijas informācija", "aktīvi")
CASH_FLOW_HEADER = "līguma naudas plūsma"

DATE, EVENT, FUND, NAV, PRICE, UNITS_CHANGE, VALUE_CHANGE, CASH_FLOW, UNITS_AFTER = range(9)


def _sheet(data: bytes) -> xlrd.sheet.Sheet | None:
    try:
        book = xlrd.open_workbook(file_contents=data, on_demand=True)
    except xlrd.XLRDError:
        return None
    return book.sheet_by_index(0) if book.nsheets else None


def _header(sheet: xlrd.sheet.Sheet) -> list[str]:
    if sheet.nrows == 0:
        return []
    return [str(c.value).strip().lower() for c in sheet.row(0)]


def looks_like(data: bytes) -> bool:
    sheet = _sheet(data)
    if sheet is None:
        return False
    header = _header(sheet)
    return tuple(header[:3]) == HEADER and CASH_FLOW_HEADER in header


def _date(cell: xlrd.sheet.Cell, datemode: int) -> date:
    if cell.ctype == xlrd.XL_CELL_DATE:
        return xlrd.xldate_as_datetime(cell.value, datemode).date()
    return datetime.strptime(str(cell.value).strip(), "%d.%m.%Y").date()


def _number(cell: xlrd.sheet.Cell) -> Decimal | None:
    if cell.ctype == xlrd.XL_CELL_NUMBER:
        return Decimal(str(cell.value))
    text = str(cell.value).strip().replace(" ", "").replace(",", ".")
    return Decimal(text) if text else None


def _cents(value: Decimal) -> int:
    return int((value * 100).to_integral_value())


def parse(data: bytes) -> ParsedStatement:
    sheet = _sheet(data)
    if sheet is None:
        raise StatementError(tr("file_unknown_format"))
    datemode = sheet.book.datemode
    header = _header(sheet)
    cash_col = header.index(CASH_FLOW_HEADER) if CASH_FLOW_HEADER in header else CASH_FLOW

    funds: dict[tuple[date, str], list[dict]] = {}
    summaries: list[tuple[int, date, str, int]] = []
    skipped = 0
    for r in range(1, sheet.nrows):
        cells = sheet.row(r)
        if len(cells) <= cash_col or not str(cells[EVENT].value).strip():
            continue
        try:
            day = _date(cells[DATE], datemode)
            cash = _number(cells[cash_col])
        except (ValueError, ArithmeticError) as e:
            raise StatementError(tr("bad_amount", value=repr(cells[cash_col].value))) from e
        event = str(cells[EVENT].value).strip()
        fund = str(cells[FUND].value).strip()
        if fund:
            funds.setdefault((day, event), []).append(
                {
                    "fund": fund,
                    "unit_price": str(_number(cells[PRICE]) or ""),
                    "units_change": str(_number(cells[UNITS_CHANGE]) or ""),
                    "value_change": str(_number(cells[VALUE_CHANGE]) or ""),
                    "units_after": str(_number(cells[UNITS_AFTER]) or ""),
                }
            )
        if cash is None or cash == 0:
            skipped += 1
            continue
        summaries.append((r + 1, day, event, _cents(cash)))

    rows: list[ParsedRow] = []
    seen: Counter[tuple] = Counter()
    for line, day, event, amount in summaries:
        key = (day, event, amount)
        seen[key] += 1  # same event, day and amount twice in one file stays two rows
        rows.append(
            ParsedRow(
                booked_on=day,
                amount_cents=amount,
                description=event,
                external_id=f"life:{row_hash(day, event, amount, seen[key])}",
                raw={"line": line, "funds": funds.get((day, event), [])},
            )
        )
    rows.sort(key=lambda row: row.booked_on)
    return ParsedStatement(
        source="swedbank_life_xls",
        institution=INSTITUTION,
        rows=rows,
        skipped_rows=skipped,
    )
