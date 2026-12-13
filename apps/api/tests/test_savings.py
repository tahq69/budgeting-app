from tests.test_imports import _accounts, _upload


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
