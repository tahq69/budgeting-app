from pathlib import Path

FIX = Path(__file__).parent / "fixtures"


def _accounts(c):
    sw = c.post(
        "/api/accounts", json={"name": "Swedbank", "type": "checking", "institution": "Swedbank"}
    ).json()
    rv = c.post(
        "/api/accounts", json={"name": "Revolut", "type": "card", "institution": "Revolut"}
    ).json()
    return sw, rv


def _upload(c, name, account_id=None, preview=False):
    data = {"account_id": str(account_id)} if account_id else {}
    url = "/api/imports/preview" if preview else "/api/imports"
    return c.post(url, files={"file": (name, (FIX / name).read_bytes())}, data=data)


def test_preview_suggests_account(authed):
    sw, rv = _accounts(authed)
    p = _upload(authed, "swedbank.csv", preview=True).json()
    assert p["suggested_account_id"] == sw["id"] and p["rows_new"] == 8
    p = _upload(authed, "revolut.csv", preview=True).json()
    assert p["suggested_account_id"] == rv["id"] and p["rows_ignored"] == 1


def test_import_reconciles_categorises_and_matches(authed):
    sw, rv = _accounts(authed)
    r = _upload(authed, "swedbank.csv", sw["id"]).json()
    assert r["rows_imported"] == 8
    assert r["opening_balance_set"] is True
    assert r["account_balance_cents"] == r["statement_closing_cents"] == 226530
    assert r["unknown_loans"] == ["25-000001-PK"]
    assert r["transfers_by_rule"] == 1  # Krājrīks round-up

    r = _upload(authed, "revolut.csv", rv["id"]).json()
    assert r["transfers_matched"] == 1  # Swedbank "Revolut**" -400 <-> Revolut deposit +400
    assert r["transfers_by_rule"] == 1  # "To investment account"
    assert r["account_balance_cents"] == 25950

    cats = {c["id"]: c["name_ru"] for c in authed.get("/api/categories").json()}
    txs = authed.get("/api/transactions?limit=100").json()["items"]
    by_text = {t["counterparty"] or t["description"]: t for t in txs}
    assert cats[by_text["MAXIMA LV R095 LV-1067 Riga"]["category_id"]] == "Продукты"
    assert cats[by_text["Circle K"]["category_id"]] == "Топливо"
    assert cats[by_text["DARBA DEVĒJS SIA"]["category_id"]] == "Зарплата"
    assert by_text["Revolut**0032* D02 R296 Dublin"]["transfer_id"] is not None


def test_reimport_skips_duplicates_and_undo(authed):
    sw, _ = _accounts(authed)
    first = _upload(authed, "swedbank.csv", sw["id"]).json()
    again = _upload(authed, "swedbank.csv", sw["id"]).json()
    assert again["rows_imported"] == 0 and again["rows_duplicate"] == 8
    assert authed.delete(f"/api/imports/{first['batch_id']}").status_code == 204
    assert authed.get("/api/transactions").json()["total"] == 0


def test_adding_debt_links_past_payments(authed):
    sw, _ = _accounts(authed)
    _upload(authed, "swedbank.csv", sw["id"])
    debt = authed.post(
        "/api/debts",
        json={
            "name": "Кредит",
            "kind": "loan",
            "reference": "25-000001-PK",
            "original_amount_cents": 1000000,
            "current_balance_cents": 500000,
            "balance_as_of": "2026-03-06",
        },
    ).json()
    linked = authed.get(f"/api/transactions?debt_id={debt['id']}").json()
    assert linked["total"] == 2
    summary = authed.get("/api/reports/month?month=2026-03").json()
    assert summary["debt_principal_cents"] == 50000
    # Interest is spending, principal and Krājrīks round-ups are not. The Revolut top-up still
    # counts until the Revolut statement is imported and pairs it.
    assert summary["expense_cents"] == 1234 + 30000 + 170 + 2000 + 40000
    assert summary["income_cents"] == 250000


def test_manual_category_with_rule_and_transfer(authed):
    sw, _ = _accounts(authed)
    _upload(authed, "swedbank.csv", sw["id"])
    cats = {c["name_ru"]: c["id"] for c in authed.get("/api/categories").json()}
    unknown = authed.get("/api/transactions?uncategorized=true&q=nezin").json()["items"][0]
    r = authed.patch(
        f"/api/transactions/{unknown['id']}",
        json={"category_id": cats["Подарки"], "create_rule": True},
    ).json()
    assert r["transaction"]["category_locked"] is True
    rules = authed.get("/api/rules").json()
    assert any(x["pattern"] == "nezināms veikals" and x["priority"] == 0 for x in rules)
    # mark as transfer, then undo
    r = authed.patch(f"/api/transactions/{unknown['id']}", json={"is_transfer": True}).json()
    assert r["transaction"]["transfer_id"] is not None
    assert r["transaction"]["category_id"] is None
    r = authed.patch(f"/api/transactions/{unknown['id']}", json={"is_transfer": False}).json()
    assert r["transaction"]["transfer_id"] is None


def test_bad_file_is_422(authed):
    sw, _ = _accounts(authed)
    r = authed.post(
        "/api/imports", files={"file": ("x.csv", b"hello")}, data={"account_id": str(sw["id"])}
    )
    assert r.status_code == 422


def test_apply_rules_reports_what_each_rule_changed(authed):
    sw, _ = _accounts(authed)
    _upload(authed, "swedbank.csv", sw["id"])
    cats = {c["name_ru"]: c["id"] for c in authed.get("/api/categories").json()}
    unknown = authed.get("/api/transactions?uncategorized=true&q=nezin").json()["items"][0]
    rule = authed.post(
        "/api/rules", json={"pattern": "nezināms", "category_id": cats["Подарки"]}
    ).json()
    r = authed.post("/api/rules/apply").json()
    assert r["categorized"] >= 1
    group = next(g for g in r["changes"] if g["rule"]["id"] == rule["id"])
    assert [t["id"] for t in group["transactions"]] == [unknown["id"]]
    assert group["transactions"][0]["category_id"] == cats["Подарки"]
    assert authed.post("/api/rules/apply").json()["changes"] == []
