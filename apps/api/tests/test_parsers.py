from pathlib import Path

import pytest

from app.importers import StatementError, parse_statement

FIX = Path(__file__).parent / "fixtures"


def test_swedbank_parses_and_reconciles():
    s = parse_statement((FIX / "swedbank.csv").read_bytes())
    assert s.source == "swedbank_csv"
    assert s.account_identifier == "LV00HABA0000000000001"
    assert len(s.rows) == 8
    assert s.opening_balance_cents == 100000
    assert s.closing_balance_cents == 226530
    assert s.opening_balance_cents + sum(r.amount_cents for r in s.rows) == s.closing_balance_cents
    # Principal and interest share an archive code but must stay distinct rows.
    assert len({r.external_id for r in s.rows}) == len(s.rows)
    loan = [r for r in s.rows if r.hint]
    assert {(r.hint, r.reference, r.amount_cents) for r in loan} == {
        ("loan_principal", "25-000001-PK", -50000),
        ("loan_interest", "25-000001-PK", -30000),
    }
    maxima = s.rows[0]
    assert maxima.occurred_at.date().isoformat() == "2026-03-01"  # purchase date, not booking
    assert maxima.booked_on.isoformat() == "2026-03-02"


def test_revolut_skips_reverted_and_keeps_fees():
    s = parse_statement((FIX / "revolut.csv").read_bytes())
    assert s.source == "revolut_csv"
    assert len(s.rows) == 4 and s.skipped_rows == 1
    assert s.opening_balance_cents == 1350
    fuel = next(r for r in s.rows if r.counterparty == "Circle K")
    assert (fuel.amount_cents, fuel.fee_cents) == (-5000, 50)
    assert s.opening_balance_cents + sum(r.amount_cents - r.fee_cents for r in s.rows) == 25950


def test_same_file_gives_same_ids():
    a = parse_statement((FIX / "revolut.csv").read_bytes())
    b = parse_statement((FIX / "revolut.csv").read_bytes())
    assert [r.external_id for r in a.rows] == [r.external_id for r in b.rows]


def test_cp1257_encoding_is_read():
    text = (FIX / "swedbank.csv").read_text(encoding="utf-8")
    s = parse_statement(text.encode("cp1257"))
    assert any("Krājrīkā" in r.description for r in s.rows)


@pytest.mark.parametrize("data", [b"", b"a,b,c\n1,2,3\n"])
def test_unknown_files_are_rejected(data):
    with pytest.raises(StatementError):
        parse_statement(data)


def test_swedbank_life_xls_keeps_only_cash_flows():
    s = parse_statement((FIX / "swedbank_life.xls").read_bytes())
    assert s.source == "swedbank_life_xls"
    assert [(str(r.booked_on), r.amount_cents, r.description) for r in s.rows] == [
        ("2026-03-20", 5000, "Iemaksa"),
        ("2026-04-01", -100, "Maksa par dzīvības apdrošināšanu"),
        ("2026-04-01", -5, "Administratīvie izdevumi"),
        ("2026-04-01", -1, "Garantētās summas komisija"),
    ]
    assert s.skipped_rows == 6  # per-fund rows: the fee split and the unit purchases
    assert [f["fund"] for f in s.rows[1].raw["funds"]] == [
        "Example Equity Fund EUR",
        "Example Bond ETF",
    ]
    again = parse_statement((FIX / "swedbank_life.xls").read_bytes())
    assert [r.external_id for r in again.rows] == [r.external_id for r in s.rows]
