from datetime import date, timedelta

from sqlalchemy import select
from tests.test_imports import _accounts

from app.db import SessionLocal
from app.models import (
    Category,
    Debt,
    DebtKind,
    DebtScheduleEntry,
    Household,
    Transaction,
    Transfer,
)
from app.seed import create_household
from app.services import forecast

TODAY = date(2026, 12, 13)
MONTHS = [(2026, m) for m in range(8, 13)]  # Aug..Dec


class Rows:
    """Writes made-up transactions straight into the test database."""

    def __init__(self, db):
        self.db = db
        self.household_id = db.scalar(select(Household.id).order_by(Household.id))
        self.n = 0

    def category(self, name_ru):
        return self.db.scalar(
            select(Category.id).where(
                Category.household_id == self.household_id, Category.name_ru == name_ru
            )
        )

    def salary(self, account_id, day, cents, party="EMPLOYER SIA", text="ALGA"):
        self.add(account_id, day, cents, party, text, category_id=self.category("Зарплата"))

    def add(self, account_id, day, cents, party, text="", **extra):
        self.n += 1
        self.db.add(
            Transaction(
                household_id=self.household_id,
                account_id=account_id,
                booked_on=day,
                amount_cents=cents,
                counterparty=party,
                description=text,
                external_id=f"t{self.n}",
                **extra,
            )
        )


def _salary_and_bills(rows, account_id, months=MONTHS, electricity_months=None):
    for y, m in months:
        rows.salary(account_id, date(y, m, 10), 200000)
        rows.add(account_id, date(y, m, 5), -999, "NETFLIX.COM", "NETFLIX")
    for y, m in electricity_months or months[:-1]:
        rows.add(account_id, date(y, m, 20), -5000, "ELEKTRUM", "ELEKTRIBA")


def test_forecast_until_payday(authed):
    sw, rv = _accounts(authed)
    with SessionLocal() as db:
        rows = Rows(db)
        _salary_and_bills(rows, sw["id"])
        rows.add(sw["id"], date(2026, 12, 12), -3000, "MAXIMA LV", "PIRKUMS")  # last import
        db.commit()
        f = forecast.build(db, rows.household_id, TODAY, days=60)

    balance = 5 * 200000 - 5 * 999 - 4 * 5000 - 3000
    assert f.balance_cents == balance
    assert f.as_of == date(2026, 12, 12)
    assert [(e.day, e.name, e.amount_cents, e.kind) for e in f.events] == [
        (date(2026, 12, 20), "ELEKTRUM", -5000, "bill"),
        (date(2027, 1, 5), "NETFLIX.COM", -999, "bill"),
        (date(2027, 1, 10), "EMPLOYER SIA", 200000, "income"),
        (date(2027, 1, 20), "ELEKTRUM", -5000, "bill"),
        (date(2027, 2, 5), "NETFLIX.COM", -999, "bill"),
        (date(2027, 2, 10), "EMPLOYER SIA", 200000, "income"),
    ]
    assert not any(e.late for e in f.events)
    assert f.payday == date(2027, 1, 10) and f.payday_name == "EMPLOYER SIA"
    assert f.free_until == date(2027, 1, 9)
    assert f.free_cents == balance - 5000 - 999
    # the daily line reconciles with the events
    assert f.daily[0] == (TODAY, balance)
    assert f.daily[-1] == (date(2027, 2, 11), balance + sum(e.amount_cents for e in f.events))
    by_id = {a.account_id: a for a in f.accounts}
    assert (by_id[sw["id"]].lowest_cents, by_id[sw["id"]].lowest_on) == (
        balance - 5000 - 999,
        date(2027, 1, 5),
    )
    assert by_id[rv["id"]].as_of is None and by_id[rv["id"]].balance_cents == 0


def test_salary_is_found_by_category_not_by_the_payers_spelling(authed):
    sw, rv = _accounts(authed)
    spellings = [
        ("ACME P.C Insurance Ltd (publ) filiale", "Darba alga par 07.2026"),
        ("ACME P.C InsuranceLtdPubl fi", "Darba alga par 08.2026"),
        ("ACME P.C Insurance Ltd (publ) filiale", "Alga par un premija"),
        ("ACME P&C Insurance Ltd (publ) filiale", "Darba alga par 10.2026"),
        ("ACME P&C Insurance Ltd (publ) filiale", "Alga par"),
    ]
    with SessionLocal() as db:
        rows = Rows(db)
        for (y, m), (party, text) in zip([(2026, m) for m in range(7, 12)], spellings, strict=True):
            rows.salary(sw["id"], date(y, m, 2), 180000, party, text)
            # a regular benefit in another category, and an uncategorized refund: not salary
            rows.add(
                sw["id"],
                date(y, m, 15),
                9000,
                "VSAA",
                "Pabalsts",
                category_id=rows.category("Пособия"),
            )
            rows.add(sw["id"], date(y, m, 20), 1500, "SHOP SIA", "Atmaksa")
        # the partner's salary arrives into their own account on another day
        for y, m in [(2026, m) for m in range(8, 12)]:
            rows.salary(rv["id"], date(y, m, 25), 150000, "OTHER EMPLOYER", "Salary")
        db.commit()
        f = forecast.build(db, rows.household_id, date(2026, 11, 28), days=40)

    income = [(e.day, e.account_id, e.amount_cents) for e in f.events if e.kind == "income"]
    assert income == [
        (date(2026, 12, 2), sw["id"], 180000),
        (date(2026, 12, 25), rv["id"], 150000),
        (date(2027, 1, 2), sw["id"], 180000),
    ]
    assert f.payday == date(2026, 12, 2)  # the larger salary
    assert f.payday_name == "ACME P&C Insurance Ltd (publ) filiale"  # the latest spelling


def test_unimported_payments_are_late_and_hidden_ones_are_left_out(authed):
    sw, _ = _accounts(authed)
    months = MONTHS[:-1]  # the last statement ends in November
    with SessionLocal() as db:
        rows = Rows(db)
        _salary_and_bills(rows, sw["id"], months=months, electricity_months=months)
        rows.add(sw["id"], date(2026, 11, 30), -3000, "MAXIMA LV", "PIRKUMS")
        db.commit()
        f = forecast.build(db, rows.household_id, TODAY, days=30)

    late = [(e.day, e.name) for e in f.events if e.late]
    assert late == [(date(2026, 12, 5), "NETFLIX.COM"), (date(2026, 12, 10), "EMPLOYER SIA")]
    # a late salary counts as money that is already there; the next one is payday
    assert f.payday == date(2027, 1, 10)
    assert f.free_cents == f.balance_cents - 999 + 200000 - 5000 - 999

    netflix = next(e.key for e in f.events if e.name == "NETFLIX.COM")
    r = authed.put("/api/recurring/override", json={"key": netflix, "hidden": True})
    assert r.status_code == 204
    with SessionLocal() as db:
        f = forecast.build(db, rows.household_id, TODAY, days=30)
    assert "NETFLIX.COM" not in {e.name for e in f.events}


def test_loan_uses_the_bank_schedule(authed):
    sw, _ = _accounts(authed)
    with SessionLocal() as db:
        rows = Rows(db)
        debt = Debt(
            household_id=rows.household_id,
            name="Car loan",
            kind=DebtKind.loan,
            reference="LV-123",
            original_amount_cents=1000000,
            current_balance_cents=800000,
            balance_as_of=date(2026, 8, 1),
        )
        db.add(debt)
        db.flush()
        for y, m in MONTHS:
            loan = {"reference": "LV-123", "debt_id": debt.id}
            rows.add(
                sw["id"],
                date(y, m, 10),
                -20000,
                "",
                "Aizdevuma pamatsumma: LV-123",
                hint="loan_principal",
                **loan,
            )
            rows.add(
                sw["id"],
                date(y, m, 10),
                -3000,
                "",
                "Uzkrātie procenti: LV-123",
                hint="loan_interest",
                **loan,
            )
        schedule = [((2027, 1, 10), 21000, 2800), ((2027, 2, 10), 21100, 2700)]
        for due, principal, interest in schedule:
            db.add(
                DebtScheduleEntry(
                    debt_id=debt.id,
                    due_on=date(*due),
                    opening_balance_cents=0,
                    principal_cents=principal,
                    interest_cents=interest,
                )
            )
        db.commit()
        f = forecast.build(db, rows.household_id, TODAY, days=60)

    assert [(e.day, e.name, e.amount_cents, e.kind, e.source) for e in f.events] == [
        (date(2027, 1, 10), "Car loan", -23800, "loan", "schedule"),
        (date(2027, 2, 10), "Car loan", -23800, "loan", "schedule"),
    ]


def test_transfer_between_own_accounts_keeps_the_total(authed):
    sw, rv = _accounts(authed)
    with SessionLocal() as db:
        rows = Rows(db)
        rows.add(sw["id"], date(2026, 12, 12), 50000, "EMPLOYER SIA", "ALGA")
        for y, m in MONTHS[:-1]:
            t = Transfer(household_id=rows.household_id, matched_by="auto")
            db.add(t)
            db.flush()
            rows.add(sw["id"], date(y, m, 25), -10000, "Revolut**1234", "", transfer_id=t.id)
            rows.add(rv["id"], date(y, m, 25), 10000, "", "Apple Pay deposit", transfer_id=t.id)
        db.commit()
        f = forecast.build(db, rows.household_id, TODAY, days=20)

    # the Revolut side of a top-up is not income
    assert [(e.day, e.kind, e.account_id, e.to_account_id) for e in f.events] == [
        (date(2026, 12, 25), "transfer", sw["id"], rv["id"]),
    ]
    assert f.free_cents == f.balance_cents
    assert all(total == f.balance_cents for _, total in f.daily)
    by_id = {a.account_id: a for a in f.accounts}
    assert (by_id[sw["id"]].lowest_cents, by_id[sw["id"]].lowest_on) == (0, date(2026, 12, 25))


def test_forecast_endpoint_and_other_household(authed):
    sw, _ = _accounts(authed)
    with SessionLocal() as db:
        rows = Rows(db)
        _salary_and_bills(rows, sw["id"])
        other = create_household(db, "Другие")
        db.commit()
        assert forecast.build(db, other.id, TODAY).accounts == []
        assert forecast.build(db, other.id, TODAY).events == []

    r = authed.get("/api/forecast?days=30")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["end"] == (date.today() + timedelta(days=30)).isoformat()
    assert len(body["daily"]) == 31
    assert {a["name"] for a in body["accounts"]} == {"Swedbank", "Revolut"}
    assert authed.get("/api/forecast?days=500").status_code == 422
