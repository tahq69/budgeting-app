from tests.test_imports import FIX, _accounts, _upload


def _savings(c, sw_id):
    pot = c.post(
        "/api/accounts",
        json={"name": "Krājrīks", "type": "savings", "opening_balance_cents": 10000},
    ).json()
    batch = _upload(c, "swedbank.csv", sw_id).json()
    return pot, batch


def _balance(c, account_id):
    return next(a for a in c.get("/api/accounts").json() if a["id"] == account_id)["balance_cents"]


def test_rule_with_target_links_earlier_transfers(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    # the built-in rule already marked the round-up as a one-leg transfer
    assert _balance(authed, pot["id"]) == 10000
    rule = authed.post(
        "/api/rules",
        json={"pattern": "iemaksa krājrīkā", "action": "transfer", "target_account_id": pot["id"]},
    ).json()
    assert rule["target_account_id"] == pot["id"]
    r = authed.post("/api/rules/apply").json()
    assert any(g["rule"]["id"] == rule["id"] for g in r["changes"])
    assert _balance(authed, pot["id"]) == 10066
    pots = authed.get("/api/reports/savings?year=2026").json()
    assert pots == [
        {
            "account_id": pot["id"],
            "name": "Krājrīks",
            "type": "savings",
            "balance_cents": 10066,
            "deposited_cents": 66,
            "withdrawn_cents": 0,
        }
    ]
    # applying again does not add a second mirror
    authed.post("/api/rules/apply")
    assert _balance(authed, pot["id"]) == 10066
    # spending is unchanged: a transfer is never an expense (the 400 top-up has no Revolut leg here)
    month = authed.get("/api/reports/month?month=2026-03").json()
    assert month["expense_cents"] == 1234 + 40000 + 170 + 2000 + 30000


def test_manual_transfer_to_pot_and_undo(authed):
    sw, _ = _accounts(authed)
    pot, batch = _savings(authed, sw["id"])
    tx = authed.get("/api/transactions?q=nezin").json()["items"][0]
    r = authed.patch(
        f"/api/transactions/{tx['id']}",
        json={"is_transfer": True, "transfer_account_id": pot["id"], "create_rule": True},
    )
    assert r.status_code == 200
    assert _balance(authed, pot["id"]) == 12000
    rules = authed.get("/api/rules").json()
    assert any(
        x["pattern"] == "nezināms veikals" and x["target_account_id"] == pot["id"] for x in rules
    )
    mirror = authed.get(f"/api/transactions?account_id={pot['id']}").json()["items"][0]
    assert mirror["hint"] == "mirror" and mirror["amount_cents"] == 2000
    assert authed.patch(f"/api/transactions/{mirror['id']}", json={"note": "x"}).status_code == 409
    # "not a transfer" removes the mirror
    authed.patch(f"/api/transactions/{tx['id']}", json={"is_transfer": False})
    assert _balance(authed, pot["id"]) == 10000
    # mark again, then undo the whole import: the mirror goes with it
    authed.patch(
        f"/api/transactions/{tx['id']}",
        json={"is_transfer": True, "transfer_account_id": pot["id"]},
    )
    assert _balance(authed, pot["id"]) == 12000
    assert authed.delete(f"/api/imports/{batch['batch_id']}").status_code == 204
    assert _balance(authed, pot["id"]) == 10000


def test_savings_year_report(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    authed.post(
        "/api/rules",
        json={"pattern": "iemaksa krājrīkā", "action": "transfer", "target_account_id": pot["id"]},
    )
    authed.post("/api/rules/apply")
    r = authed.get("/api/reports/savings/year?year=2026").json()
    assert len(r["months"]) == 12
    march = r["months"][2]
    assert march["month"] == "2026-03"
    assert march["income_cents"] == 250000
    assert march["deposited_cents"] == 66
    assert march["by_pot"] == {str(pot["id"]): 66}
    assert (r["income_cents"], r["deposited_cents"], r["withdrawn_cents"]) == (250000, 66, 0)
    month = authed.get("/api/reports/month?month=2026-03").json()
    assert (month["savings_in_cents"], month["savings_out_cents"]) == (66, 0)


def test_user_transfer_rule_overrides_builtin_category(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    maxima = authed.get("/api/transactions?q=r095").json()["items"][0]
    assert maxima["category_id"] is not None  # set by a built-in rule
    authed.post(
        "/api/rules",
        json={"pattern": "maxima", "action": "transfer", "target_account_id": pot["id"]},
    )
    authed.post("/api/rules/apply")
    maxima = authed.get("/api/transactions?q=r095").json()["items"][0]
    assert maxima["category_id"] is None and maxima["transfer_id"] is not None
    # the Maxima purchase and the Krājrīks round-up "…/Maxima/…" both match
    assert _balance(authed, pot["id"]) == 10000 + 1234 + 66
    # a category picked by hand is never changed
    tx = authed.get("/api/transactions?q=nezin").json()["items"][0]
    cats = {c["name_ru"]: c["id"] for c in authed.get("/api/categories").json()}
    authed.patch(f"/api/transactions/{tx['id']}", json={"category_id": cats["Подарки"]})
    authed.post("/api/rules", json={"pattern": "nezin", "category_id": cats["Одежда"]})
    authed.post("/api/rules/apply")
    tx = authed.get("/api/transactions?q=nezin").json()["items"][0]
    assert tx["category_id"] == cats["Подарки"]


def _upload_text(c, name, text, account_id):
    return c.post(
        "/api/imports",
        files={"file": (name, text.encode())},
        data={"account_id": str(account_id)},
    )


# A Swedbank statement of the savings account itself: the 0.66 round-up arrives on 03.03.
SAVINGS_CSV = (FIX / "swedbank_savings.csv").read_text()


def test_imported_savings_statement_completes_rule_transfer(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    authed.post(
        "/api/rules",
        json={"pattern": "iemaksa krājrīkā", "action": "transfer", "target_account_id": pot["id"]},
    )
    authed.post("/api/rules/apply")
    assert _balance(authed, pot["id"]) == 10066  # opening 100.00 + mirror 0.66
    batch = _upload_text(authed, "savings.csv", SAVINGS_CSV, pot["id"]).json()
    items = authed.get(f"/api/transactions?account_id={pot['id']}").json()["items"]
    # the real row replaced the mirror: part of the transfer, balance not doubled
    roundup = next(t for t in items if t["amount_cents"] == 66)
    assert roundup["hint"] is None and roundup["transfer_id"] is not None
    assert not any(t["hint"] == "mirror" for t in items)
    assert _balance(authed, pot["id"]) == 10074
    # undoing the savings import brings the mirror back
    authed.delete(f"/api/imports/{batch['batch_id']}")
    items = authed.get(f"/api/transactions?account_id={pot['id']}").json()["items"]
    assert [(t["amount_cents"], t["hint"]) for t in items] == [(66, "mirror")]
    assert _balance(authed, pot["id"]) == 10066


def test_rule_transfer_without_target_gets_its_savings_side(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])  # built-in rule marks the round-up as one-sided
    _upload_text(authed, "savings.csv", SAVINGS_CSV, pot["id"])
    items = authed.get(f"/api/transactions?account_id={pot['id']}").json()["items"]
    roundup = next(t for t in items if t["amount_cents"] == 66)
    # both statements' round-up rows were marked by the built-in rule; now they are one transfer
    sides = authed.get("/api/transactions?kind=transfers&q=krājrīkā").json()["items"]
    assert {t["transfer_id"] for t in sides} == {roundup["transfer_id"]}
    assert len(sides) == 2
    cats = {c["id"]: c["name_ru"] for c in authed.get("/api/categories").json()}
    by_amount = {t["amount_cents"]: cats.get(t["category_id"]) for t in items}
    assert by_amount[10] == "Проценты по вкладам" and by_amount[-2] == "Налоги и пошлины"
    month = authed.get("/api/reports/month?month=2026-03").json()
    assert month["income_cents"] == 250000 + 10  # the 0.66 is not income, the interest is


def test_point_existing_transfer_at_pot_with_rule(authed):
    sw, _ = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    roundup = authed.get("/api/transactions?q=krājrīkā").json()["items"][0]
    assert roundup["transfer_id"] is not None  # built-in rule
    r = authed.patch(
        f"/api/transactions/{roundup['id']}",
        json={"is_transfer": True, "transfer_account_id": pot["id"], "create_rule": True},
    )
    assert r.status_code == 200
    assert _balance(authed, pot["id"]) == 10066
    rule = next(x for x in authed.get("/api/rules").json() if x["target_account_id"] == pot["id"])
    # the description without amounts and dates, not the account holder's name
    assert rule["pattern"] == "iemaksa krājrīkā pēc pirkuma"
    # a transfer that already has its other side cannot get a pot side as well
    again = authed.patch(
        f"/api/transactions/{roundup['id']}",
        json={"is_transfer": True, "transfer_account_id": pot["id"]},
    )
    assert again.status_code == 409


def test_life_insurance_policy_statement_pairs_with_bank_payment(authed):
    sw, _ = _accounts(authed)
    policy = authed.post(
        "/api/accounts",
        json={
            "name": "Child future",
            "type": "investment",
            "institution": "Swedbank Life Insurance",
        },
    ).json()
    _upload(authed, "swedbank_life_payment.csv", sw["id"])
    p = _upload(authed, "swedbank_life.xls", preview=True).json()
    assert p["suggested_account_id"] == policy["id"] and p["rows_new"] == 4
    r = _upload(authed, "swedbank_life.xls", policy["id"]).json()
    assert r["rows_imported"] == 4 and r["transfers_matched"] == 1
    assert _balance(authed, policy["id"]) == 4894  # 50.00 paid in, 1.06 of fees
    txs = authed.get(f"/api/transactions?account_id={policy['id']}").json()
    cats = {c["id"]: c["name_ru"] for c in authed.get("/api/categories").json()}
    by_text = {t["description"]: t for t in txs["items"]}
    assert by_text["Iemaksa"]["transfer_id"] is not None
    assert cats[by_text["Maksa par dzīvības apdrošināšanu"]["category_id"]] == "Страхование"
    assert cats[by_text["Administratīvie izdevumi"]["category_id"]] == "Банковские комиссии"
    assert cats[by_text["Garantētās summas komisija"]["category_id"]] == "Банковские комиссии"
    pot = authed.get("/api/reports/savings?year=2026").json()[0]
    assert pot["deposited_cents"] == 5000 and pot["balance_cents"] == 4894


def test_list_names_other_side_and_filters_savings(authed):
    sw, rv = _accounts(authed)
    pot, _ = _savings(authed, sw["id"])
    authed.post(
        "/api/rules",
        json={"pattern": "iemaksa krājrīkā", "action": "transfer", "target_account_id": pot["id"]},
    )
    authed.post("/api/rules/apply")
    _upload(authed, "revolut.csv", rv["id"])
    items = authed.get("/api/transactions?kind=savings").json()["items"]
    assert [(t["account_id"], t["other_account_id"], t["amount_cents"]) for t in items] == [
        (sw["id"], pot["id"], -66)
    ]
    in_pot = authed.get(f"/api/transactions?kind=savings&account_id={pot['id']}").json()["items"]
    assert [(t["other_account_id"], t["amount_cents"]) for t in in_pot] == [(sw["id"], 66)]
    transfers = authed.get("/api/transactions?kind=transfers").json()["items"]
    top_up = next(t for t in transfers if t["amount_cents"] == -40000)
    assert top_up["other_account_id"] == rv["id"]
