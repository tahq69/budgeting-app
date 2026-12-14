"""Repayment schedules in different layouts: made-up numbers only."""

from datetime import date

import pytest

from app.importers import StatementError
from app.importers.loan_schedule import Columns, build_rows, guess_columns, read_table

# A leasing schedule copied from a PDF: the header falls apart into lines, columns are separated
# by single spaces and thousands by a space too; a contract row that pays nothing; a totals row.
LEASING = """Maksājuma
termiņš
Atlikusī
vērtība
Izpirkuma maksājums
Procentu
maksājums
Līguma
atlīdzība PVN Maksājums kopā
01.02.2026 1 250.00 0.00 0.00 0.00 0.00 0.00
15.03.2026 1 250.00 300.00 6.25 15.00 3.15 324.40
15.04.2026 950.00 300.00 4.75 0.00 0.00 304.75
15.05.2026 650.00 300.00 3.25 0.00 0.00 303.25
15.06.2026 350.00 300.00 1.75 0.00 0.00 301.75
15.07.2026 50.00 50.00 0.25 0.00 0.00 50.25
Kopā: 1 250.00 16.25 15.00 3.15 1 284.40
"""


def test_leasing_layout_is_split_and_guessed():
    table = read_table(LEASING)
    assert [r.due_on for r in table][:2] == [date(2026, 2, 1), date(2026, 3, 15)]
    assert table[1].cells == ["1 250.00", "300.00", "6.25", "15.00", "3.15", "324.40"]
    assert all(len(r.cells) == 6 for r in table)

    guess = guess_columns(table)
    assert guess == Columns(balance=0, principal=1, interest=2, total=5, fees=[3, 4])

    rows = build_rows(table, guess)
    assert len(rows) == 5  # the contract row pays nothing
    first = rows[0]
    assert (first.due_on, first.opening_balance_cents, first.principal_cents) == (
        date(2026, 3, 15),
        125000,
        30000,
    )
    assert (first.interest_cents, first.fee_cents) == (625, 1815)
    assert sum(r.principal_cents for r in rows) == 125000


def test_principal_from_total_and_balance_worked_out():
    # no principal column chosen: principal = total - interest - fees; no balance column: the
    # balance is what is still to be repaid
    table = read_table(LEASING)
    rows = build_rows(table, Columns(interest=2, total=5, fees=[3, 4]))
    assert [r.principal_cents for r in rows] == [30000, 30000, 30000, 30000, 5000]
    assert [r.opening_balance_cents for r in rows] == [125000, 95000, 65000, 35000, 5000]


def test_bank_table_with_tabs_and_no_balance_column():
    text = (
        "Datums\tPamatsumma\tProcenti\tKopā\n"
        "06.01.2027\t400.00\t35.00\t435.00\n"
        "06.02.2027\t400.00\t31.00\t431.00\n"
        "06.03.2027\t400.00\t27.00\t427.00\n"
    )
    table = read_table(text)
    guess = guess_columns(table)
    assert guess.balance is None and guess.total == 2
    rows = build_rows(table, guess)
    assert [r.principal_cents for r in rows] == [40000, 40000, 40000]
    assert rows[0].opening_balance_cents == 120000


def test_bad_choices_and_text():
    table = read_table(LEASING)
    with pytest.raises(StatementError):
        build_rows(table, Columns(interest=2))  # neither principal nor total
    with pytest.raises(StatementError):
        build_rows(table, Columns(principal=9))  # no such column
    with pytest.raises(StatementError):
        read_table("Grafiks 01.02.2026\nnothing here")  # a dated title is not a row


def _debt(authed):
    return authed.post(
        "/api/debts",
        json={
            "name": "Car leasing",
            "kind": "leasing",
            "original_amount_cents": 0,
            "current_balance_cents": 1,
            "balance_as_of": "2026-01-01",
        },
    ).json()


def test_preview_and_import_with_chosen_columns(authed):
    debt = _debt(authed)
    r = authed.post(f"/api/debts/{debt['id']}/schedule/preview", json={"text": LEASING})
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["width"] == 6 and len(preview["rows"]) == 6
    assert preview["guess"] == {
        "balance": 0,
        "principal": 1,
        "interest": 2,
        "total": 5,
        "fees": [3, 4],
    }

    r = authed.post(
        f"/api/debts/{debt['id']}/schedule",
        json={"text": LEASING, "columns": preview["guess"]},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["rows"] == 5 and body["debt"]["current_balance_cents"] == 125000
    entries = authed.get(f"/api/debts/{debt['id']}/schedule").json()
    assert entries[0]["fee_cents"] == 1815 and entries[1]["fee_cents"] == 0

    bad = authed.post(
        f"/api/debts/{debt['id']}/schedule",
        json={"text": LEASING, "columns": {"interest": 2}},
    )
    assert bad.status_code == 422
    missing = authed.post("/api/debts/999/schedule/preview", json={"text": LEASING})
    assert missing.status_code == 404
