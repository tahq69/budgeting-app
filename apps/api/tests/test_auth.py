def test_first_run_setup_then_locked(client):
    assert client.get("/api/auth/setup").json() == {"needs_setup": True}
    r = client.post(
        "/api/auth/setup",
        json={
            "household_name": "Семья",
            "username": "Igo",
            "display_name": "Igo",
            "password": "secret123",
        },
    )
    assert r.status_code == 201
    assert r.json()["user"]["username"] == "igo"
    assert r.json()["household"]["currency"] == "EUR"
    assert client.get("/api/auth/setup").json() == {"needs_setup": False}
    again = client.post(
        "/api/auth/setup",
        json={
            "household_name": "X",
            "username": "x2",
            "display_name": "X",
            "password": "secret123",
        },
    )
    assert again.status_code == 409


def test_api_requires_login(client):
    assert client.get("/api/accounts").status_code == 401
    assert client.get("/api/auth/me").status_code == 401


def test_login_logout(authed):
    authed.post("/api/auth/logout")
    assert authed.get("/api/auth/me").status_code == 401
    assert (
        authed.post("/api/auth/login", json={"username": "igo", "password": "nope"}).status_code
        == 401
    )
    r = authed.post("/api/auth/login", json={"username": "IGO", "password": "secret123"})
    assert r.status_code == 200
    assert authed.get("/api/auth/me").json()["user"]["display_name"] == "Igo"


def test_partner_shares_household(authed):
    r = authed.post(
        "/api/users", json={"username": "wife", "display_name": "Жена", "password": "secret456"}
    )
    assert r.status_code == 201
    authed.post("/api/accounts", json={"name": "Swedbank", "type": "checking"})
    authed.post("/api/auth/logout")
    authed.post("/api/auth/login", json={"username": "wife", "password": "secret456"})
    names = [a["name"] for a in authed.get("/api/accounts").json()]
    assert names == ["Swedbank"]


def test_change_password(authed):
    bad = authed.post(
        "/api/auth/password", json={"current_password": "x", "new_password": "newsecret1"}
    )
    assert bad.status_code == 400
    ok = authed.post(
        "/api/auth/password", json={"current_password": "secret123", "new_password": "newsecret1"}
    )
    assert ok.status_code == 204
    authed.post("/api/auth/logout")
    assert (
        authed.post(
            "/api/auth/login", json={"username": "igo", "password": "newsecret1"}
        ).status_code
        == 200
    )


def test_error_messages_follow_accept_language(client):
    ru = client.get("/api/accounts", headers={"Accept-Language": "ru"})
    en = client.get("/api/accounts", headers={"Accept-Language": "en-GB,en;q=0.9"})
    default = client.get("/api/accounts", headers={"Accept-Language": "de"})
    assert ru.json()["detail"] == "Нужно войти"
    assert en.json()["detail"] == "Not signed in"
    assert default.json()["detail"] == "Нужно войти"
