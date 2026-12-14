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
    assert r.payments == [10000] * 10 and r.interest == [0] * 10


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
    assert sum(snowball.payments) == snowball.total_paid_cents
    assert sum(avalanche.interest) == avalanche.total_interest_cents


def test_minimum_puts_the_extra_on_the_chosen_debt_without_roll_over():
    debts = [
        PlanDebt(1, "Small, cheap", 100000, 5, 1000),
        PlanDebt(2, "Big, expensive", 200000, 20, 6000),
    ]
    baseline = simulate(debts, "baseline", 10000, START)  # the extra is ignored
    assert baseline.balances == simulate(debts, "minimum", 0, START).balances
    on_small = simulate(debts, "minimum", 10000, START, first_debt_id=1)
    on_big = simulate(debts, "minimum", 10000, START)  # default: the highest rate
    assert _by(on_small, 1).payoff_month < _by(baseline, 1).payoff_month
    assert _by(on_big, 2).payoff_month < _by(baseline, 2).payoff_month
    assert on_big.total_interest_cents < baseline.total_interest_cents
    # no roll-over: after the first debt is gone only its minimum is no longer paid
    avalanche = simulate(debts, "avalanche", 10000, START)
    assert avalanche.months < on_big.months < baseline.months
    first_done = _by(on_big, 2).payoff_month
    month = (int(first_done[:4]) - 2027) * 12 + int(first_done[5:]) - 1  # index of that month
    assert on_big.payments[month + 1] == 1000 + 10000  # small debt's minimum + the extra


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
    names = [s["strategy"] for s in plan["strategies"]]
    assert names == ["baseline", "minimum", "snowball", "avalanche"]
    assert plan["extra_debt_id"] == debt["id"]  # the only (so the highest-rate) debt
    base = plan["strategies"][0]["months"]

    preview = authed.get("/api/debts/plan?extra_cents=20000").json()
    assert preview["strategies"][3]["months"] < base  # avalanche
    assert preview["strategies"][1]["months"] < base  # minimum + extra on the one debt
    assert preview["strategies"][0]["months"] == base  # baseline ignores the extra
    assert authed.get("/api/debts/plan").json()["extra_cents"] == 0  # not saved

    saved = authed.put("/api/debts/plan", json={"extra_cents": 20000, "strategy": "snowball"})
    assert saved.status_code == 200
    plan = authed.get("/api/debts/plan").json()
    assert plan["extra_cents"] == 20000 and plan["strategy"] == "snowball"
    assert plan["monthly_payment_cents"] == 100000

    # "minimum" (minimums + extra on one debt) can be chosen; "baseline" is only for comparing.
    saved = authed.put("/api/debts/plan", json={"extra_cents": 20000, "strategy": "minimum"})
    assert saved.status_code == 200
    plan = authed.get("/api/debts/plan").json()
    assert plan["strategy"] == "minimum" and plan["extra_cents"] == 20000
    assert authed.put("/api/debts/plan", json={"strategy": "fastest"}).status_code == 422
    assert authed.put("/api/debts/plan", json={"strategy": "baseline"}).status_code == 422
    assert authed.put("/api/debts/plan", json={"extra_debt_id": 9999}).status_code == 404
    saved = authed.put("/api/debts/plan", json={"strategy": "minimum", "extra_debt_id": debt["id"]})
    assert saved.json()["extra_debt_id"] == debt["id"]

    authed.patch(f"/api/debts/{debt['id']}", json={"is_closed": True})
    assert authed.get("/api/debts/plan").json()["debts"] == []


def _schedule_text(first: date, months: int = 4) -> str:
    lines = ["Datums\tSākuma atlikums\tPamatsummas maksājums\tProcentu maksājums\tKopā"]
    balance = 400000
    for i in range(months):
        index = first.year * 12 + first.month - 1 + i
        due = date(index // 12, index % 12 + 1, 6)
        interest = [1300, 1000, 700, 300][i]
        total = 100000 + interest
        lines.append(
            f"{due:%d.%m.%Y}\t{balance // 100:,}.{balance % 100:02d}".replace(",", " ")
            + f"\t1 000.00\t{interest // 100}.{interest % 100:02d}\t{total / 100:,.2f}".replace(
                ",", " "
            )
        )
        balance -= 100000
    lines.append("Kopā\t4 000.00\t33.00\t4 033.00")
    return "\n".join(lines)


def test_imported_schedule_drives_debt_and_plan(authed):
    debt = authed.post(
        "/api/debts",
        json={
            "name": "Mortgage",
            "kind": "mortgage",
            "original_amount_cents": 0,
            "current_balance_cents": 1,
            "balance_as_of": "2026-01-01",
        },
    ).json()
    today = date.today()
    first = date(today.year + (today.month == 12), today.month % 12 + 1, 6)  # next month
    r = authed.post(f"/api/debts/{debt['id']}/schedule", json={"text": _schedule_text(first)})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["rows"] == 4 and body["total_interest_cents"] == 3300
    d = body["debt"]
    assert d["current_balance_cents"] == 400000 and d["original_amount_cents"] == 400000
    assert d["minimum_payment_cents"] == 101300 and d["payment_day"] == 6
    assert d["schedule_rows"] == 4 and d["schedule_end"] == body["last_due"]
    assert float(d["annual_rate_pct"]) > 0

    plan = authed.get("/api/debts/plan").json()
    baseline = plan["strategies"][0]
    assert baseline["months"] == 4 and baseline["total_interest_cents"] == 3300  # = the bank's
    faster = authed.get("/api/debts/plan?extra_cents=100000").json()["strategies"][3]
    assert faster["months"] == 2 and faster["total_interest_cents"] < 3300

    assert len(authed.get(f"/api/debts/{debt['id']}/schedule").json()) == 4
    bad = authed.post(f"/api/debts/{debt['id']}/schedule", json={"text": "hello"})
    assert bad.status_code == 422
    assert authed.delete(f"/api/debts/{debt['id']}/schedule").status_code == 204
    assert authed.get("/api/debts").json()[0]["schedule_rows"] == 0
