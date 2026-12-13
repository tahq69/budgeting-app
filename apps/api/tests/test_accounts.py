def test_account_crud(authed):
    r = authed.post(
        "/api/accounts",
        json={
            "name": "Revolut",
            "type": "card",
            "institution": "Revolut",
            "opening_balance_cents": 766,
        },
    )
    assert r.status_code == 201
    acc = r.json()
    assert acc["balance_cents"] == 766
    dup = authed.post("/api/accounts", json={"name": "Revolut", "type": "card"})
    assert dup.status_code == 409
    r = authed.patch(f"/api/accounts/{acc['id']}", json={"is_archived": True})
    assert r.json()["is_archived"] is True
    assert authed.delete(f"/api/accounts/{acc['id']}").status_code == 204
    assert authed.get("/api/accounts").json() == []


def test_default_categories_are_russian(authed):
    cats = authed.get("/api/categories").json()
    names = {c["name"] for c in cats}
    assert {"Продукты", "Зарплата", "Проценты по долгам"} <= names
    child = next(c for c in cats if c["name"] == "Топливо")
    parent = next(c for c in cats if c["id"] == child["parent_id"])
    assert parent["name"] == "Транспорт"


def test_debt_crud(authed):
    r = authed.post(
        "/api/debts",
        json={
            "name": "Автокредит",
            "kind": "loan",
            "lender": "Swedbank",
            "reference": "25-000000-PK",
            "original_amount_cents": 3000000,
            "current_balance_cents": 2400000,
            "balance_as_of": "2026-12-01",
            "annual_rate_pct": 15.9,
            "minimum_payment_cents": 83048,
            "payment_day": 15,
        },
    )
    assert r.status_code == 201, r.text
    debt = r.json()
    assert float(debt["annual_rate_pct"]) == 15.9
    r = authed.patch(f"/api/debts/{debt['id']}", json={"current_balance_cents": 2300000})
    assert r.json()["current_balance_cents"] == 2300000
    assert authed.delete(f"/api/debts/{debt['id']}").status_code == 204


def test_other_household_cannot_see_account(authed, client):
    acc = authed.post("/api/accounts", json={"name": "Swedbank", "type": "checking"}).json()
    # Simulate a second household directly in the database.
    from app.db import SessionLocal
    from app.seed import create_household, create_user

    with SessionLocal() as db:
        hh = create_household(db, "Другие")
        create_user(db, hh, "other", "secret789", "Other")
        db.commit()
    authed.post("/api/auth/logout")
    authed.post("/api/auth/login", json={"username": "other", "password": "secret789"})
    assert authed.get("/api/accounts").json() == []
    assert authed.patch(f"/api/accounts/{acc['id']}", json={"name": "x"}).status_code == 404
