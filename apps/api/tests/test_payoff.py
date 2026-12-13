from datetime import date

from tests.test_imports import _accounts, _upload

from app.services.payoff import PlanDebt, simulate

START = date(2026, 12, 13)


def _by(result, debt_id):
    return next(o for o in result.debts if o.debt_id == debt_id)


def test_zero_rate_debt_is_paid_by_minimums():
    r = simulate([PlanDebt(1, "A", 100000, 0, 10000)], "minimum", 0, START)
    assert r.months == 10 and r.debt_free_month == "2027-10"
    assert r.total_interest_cents == 0 and r.total_paid_cents == 100000
    assert r.balances[0] == 90000 and r.balances[-1] == 0


def test_snowball_and_avalanche_pick_different_targets():
    debts = [
        PlanDebt(1, "Small, cheap", 100000, 5, 1000),
        PlanDebt(2, "Big, expensive", 200000, 20, 6000),
    ]
    minimum = simulate(debts, "minimum", 0, START)
    snowball = simulate(debts, "snowball", 10000, START)
    avalanche = simulate(debts, "avalanche", 10000, START)
    assert _by(snowball, 1).order == 1  # smallest balance first
    assert _by(avalanche, 2).order == 1  # highest rate first
    assert avalanche.total_interest_cents < snowball.total_interest_cents
    assert snowball.months < minimum.months and avalanche.months < minimum.months
    # the same money goes out every month until the end
    assert snowball.total_paid_cents == 300000 + snowball.total_interest_cents


def test_minimum_below_interest_never_ends():
    r = simulate([PlanDebt(1, "A", 100000, 24, 1000)], "minimum", 0, START)
    assert r.months is None and r.debt_free_month is None
    assert _by(r, 1).payoff_month is None
    # with enough extra it does
    assert simulate([PlanDebt(1, "A", 100000, 24, 1000)], "avalanche", 20000, START).months


def test_plan_uses_linked_principal_and_saves_settings(authed):
    sw, _ = _accounts(authed)
    debt = authed.post(
        "/api/debts",
        json={
            "name": "Car loan",
            "kind": "loan",
            "reference": "25-000001-PK",
            "original_amount_cents": 1500000,
            "current_balance_cents": 1000000,
            "balance_as_of": "2026-03-01",
            "annual_rate_pct": 6,
            "minimum_payment_cents": 80000,
        },
    ).json()
    _upload(authed, "swedbank.csv", sw["id"])  # principal 500.00 paid on 06.03.2026
    listed = authed.get("/api/debts").json()
    assert listed[0]["estimated_balance_cents"] == 950000

    plan = authed.get("/api/debts/plan").json()
    assert plan["extra_cents"] == 0 and plan["strategy"] == "avalanche"
    assert plan["debts"][0]["balance_cents"] == 950000
    assert [s["strategy"] for s in plan["strategies"]] == ["minimum", "snowball", "avalanche"]
    base = plan["strategies"][0]["months"]

    preview = authed.get("/api/debts/plan?extra_cents=20000").json()
    assert preview["strategies"][2]["months"] < base
    assert authed.get("/api/debts/plan").json()["extra_cents"] == 0  # not saved

    saved = authed.put("/api/debts/plan", json={"extra_cents": 20000, "strategy": "snowball"})
    assert saved.status_code == 200
    plan = authed.get("/api/debts/plan").json()
    assert plan["extra_cents"] == 20000 and plan["strategy"] == "snowball"
    assert plan["monthly_payment_cents"] == 100000

    authed.patch(f"/api/debts/{debt['id']}", json={"is_closed": True})
    assert authed.get("/api/debts/plan").json()["debts"] == []
