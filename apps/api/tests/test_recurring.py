from datetime import date, timedelta

from tests.test_imports import _accounts

HEADER = (
    '"Klienta konts";"Ieraksta tips";"Datums";"Saņēmējs/Maksātājs";"Informācija saņēmējam";'
    '"Summa";"Valūta";"Debets/Kredīts";"Arhīva kods";"Maksājuma veids";"Refernces numurs";'
    '"Dokumenta numurs";'
)


def _month(today: date, offset: int, day: int) -> date:
    index = today.year * 12 + today.month - 1 + offset
    return date(index // 12, index % 12 + 1, day)


def _row(n: int, day: date, party: str, text: str, amount: str) -> str:
    return (
        f'"LV00HABA0000000000001";"20";"{day:%d.%m.%Y}";"{party}";"{text}";"{amount}";"EUR";'
        f'"D";"20260000{n:08d}";"CTX";"";"";'
    )


def _statement(today: date) -> bytes:
    rows = [HEADER]
    n = 0
    for offset in range(-5, 0):
        n += 1
        day = _month(today, offset, 5)
        rows.append(
            _row(n, day, "NETFLIX.COM", f"PIRKUMS 1111******2222 {day:%d.%m.%Y} NETFLIX", "9,99")
        )
        n += 1
        rows.append(_row(n, _month(today, offset, 12), "MAXIMA LV", f"PIRKUMS {n} MAXIMA", "23,10"))
        n += 1
        rows.append(_row(n, _month(today, offset, 14), "MAXIMA LV", f"PIRKUMS {n} MAXIMA", "7,45"))
    one_off = today - timedelta(days=40)
    rows.append(_row(99, one_off, "IKEA", "PIRKUMS IKEA", "150,00"))
    return ("\n".join(rows) + "\n").encode()


def test_detects_monthly_subscription_and_its_month_status(authed):
    sw, _ = _accounts(authed)
    today = date.today()
    r = authed.post(
        "/api/imports",
        files={"file": ("s.csv", _statement(today))},
        data={"account_id": str(sw["id"])},
    )
    assert r.status_code == 201, r.text

    nxt = _month(today, 1, 1).strftime("%Y-%m")
    report = authed.get(f"/api/recurring?month={nxt}").json()
    assert [i["name"] for i in report["items"]] == ["NETFLIX.COM"]  # not Maxima, not IKEA
    item = report["items"][0]
    assert item["cadence"] == "monthly" and item["day_of_month"] == 5 and item["kind"] == "bill"
    assert item["amount_cents"] == 999 and not item["amount_varies"]
    assert item["month"]["status"] == "due" and item["month"]["remaining_cents"] == 999
    assert report["remaining_cents"] == 999

    last = _month(today, -1, 1).strftime("%Y-%m")
    item = authed.get(f"/api/recurring?month={last}").json()["items"][0]
    assert item["month"]["status"] == "paid" and item["month"]["paid_cents"] == 999

    key = item["key"]
    assert (
        authed.put("/api/recurring/override", json={"key": key, "name": "Netflix"}).status_code
        == 204
    )
    assert authed.get("/api/recurring").json()["items"][0]["name"] == "Netflix"
    authed.put("/api/recurring/override", json={"key": key, "hidden": True})
    report = authed.get(f"/api/recurring?month={nxt}").json()
    assert report["items"][0]["hidden"] and report["items"][0]["name"] == "Netflix"
    assert report["remaining_cents"] == 0
