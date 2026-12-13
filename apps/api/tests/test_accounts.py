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


def test_default_categories_have_both_names(authed):
    cats = authed.get("/api/categories").json()
    names = {c["name_ru"] for c in cats}
    assert {"Продукты", "Зарплата", "Проценты по долгам"} <= names
    child = next(c for c in cats if c["name_ru"] == "Топливо")
    parent = next(c for c in cats if c["id"] == child["parent_id"])
    assert parent["name_ru"] == "Транспорт"
    assert (child["name_en"], parent["name_en"]) == ("Fuel", "Transport")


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


def test_category_create_rename_delete(authed):
    cats = {c["name_ru"]: c for c in authed.get("/api/categories").json()}
    transport = cats["Транспорт"]
    r = authed.post(
        "/api/categories",
        json={
            "name_ru": "Такси",
            "name_en": "Taxi",
            "kind": "expense",
            "parent_id": transport["id"],
        },
    )
    assert r.status_code == 201
    taxi = r.json()
    dup = authed.post(
        "/api/categories",
        json={
            "name_ru": "Такси",
            "name_en": "Taxi",
            "kind": "expense",
            "parent_id": transport["id"],
        },
    )
    assert dup.status_code == 409
    dup_en = authed.post(
        "/api/categories",
        json={
            "name_ru": "Такси 2",
            "name_en": "taxi",
            "kind": "expense",
            "parent_id": transport["id"],
        },
    )
    assert dup_en.status_code == 409
    missing_en = authed.post("/api/categories", json={"name_ru": "Без перевода", "kind": "expense"})
    assert missing_en.status_code == 422
    dup_en = authed.post(
        "/api/categories",
        json={
            "name_ru": "Такси 2",
            "name_en": "taxi",
            "kind": "expense",
            "parent_id": transport["id"],
        },
    )
    assert dup_en.status_code == 409
    missing_en = authed.post("/api/categories", json={"name_ru": "Без перевода", "kind": "expense"})
    assert missing_en.status_code == 422
    r = authed.patch(f"/api/categories/{taxi['id']}", json={"name_ru": "Такси и каршеринг"})
    assert r.json()["name_ru"] == "Такси и каршеринг"
    assert r.json()["name_en"] == "Taxi"
    authed.post("/api/rules", json={"pattern": "bolt", "category_id": taxi["id"]})
    assert authed.delete(f"/api/categories/{transport['id']}").status_code == 204
    names = {c["name_ru"] for c in authed.get("/api/categories").json()}
    assert "Транспорт" not in names and "Такси и каршеринг" not in names and "Топливо" not in names
    assert not any(r["pattern"] == "bolt" for r in authed.get("/api/rules").json())


def test_deleted_default_category_stays_deleted(authed):
    cats = {c["name_ru"]: c for c in authed.get("/api/categories").json()}
    authed.delete(f"/api/categories/{cats['Подарки']['id']}")
    names = {c["name_ru"] for c in authed.get("/api/categories").json()}
    assert "Подарки" not in names


def test_older_household_gets_new_defaults_once(authed):
    from sqlalchemy import delete, update

    from app.db import SessionLocal
    from app.models import Category, CategoryRule, Household

    cats = {c["name_ru"]: c for c in authed.get("/api/categories").json()}
    authed.delete(f"/api/categories/{cats['Подарки']['id']}")
    # pretend the household was set up with version 2 defaults
    with SessionLocal() as db:
        db.execute(delete(CategoryRule).where(CategoryRule.pattern == "starp saviem kontiem"))
        db.execute(delete(Category).where(Category.name_ru == "Проценты по вкладам"))
        db.execute(update(Household).values(defaults_version=2))
        db.commit()
    names = {c["name_ru"] for c in authed.get("/api/categories").json()}
    assert "Проценты по вкладам" in names
    assert "Подарки" not in names  # deleted earlier, stays deleted
    patterns = {r["pattern"] for r in authed.get("/api/rules").json()}
    assert "starp saviem kontiem" in patterns
