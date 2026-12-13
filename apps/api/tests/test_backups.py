import shutil
from datetime import datetime, timedelta

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.config import settings
from app.main import create_app
from app.services import backup


def _clear():
    shutil.rmtree(settings.backup_dir, ignore_errors=True)


def _stamp():
    """Tests build tables without migrations; a real database knows its schema version."""
    config = Config(str(backup.ALEMBIC_INI))
    config.attributes["configure_logger"] = False
    command.stamp(config, "head")


def test_create_download_and_restore(authed):
    _clear()
    _stamp()
    made = authed.post("/api/backups")
    assert made.status_code == 201
    name = made.json()["name"]
    assert made.json()["reason"] == "manual"
    assert [b["name"] for b in authed.get("/api/backups").json()] == [name]
    data = authed.get(f"/api/backups/{name}").content
    assert data.startswith(b"SQLite format 3\x00")

    # change something, then go back to the backup
    authed.post("/api/accounts", json={"name": "Later", "type": "checking"})
    assert len(authed.get("/api/accounts").json()) == 1
    r = authed.post(f"/api/backups/{name}/restore")
    assert r.status_code == 200, r.text
    assert r.json()["saved_as"].endswith("-pre-restore.db")
    assert authed.get("/api/accounts").json() == []  # same session cookie still valid

    # the uploaded-file route, with the pre-restore copy (which has the account)
    pre = r.json()["saved_as"]
    blob = authed.get(f"/api/backups/{pre}").content
    r = authed.post("/api/backups/restore", files={"file": ("budget.db", blob)})
    assert r.status_code == 200, r.text
    assert [a["name"] for a in authed.get("/api/accounts").json()] == ["Later"]


def test_rejects_files_that_are_not_backups(authed):
    _clear()
    r = authed.post("/api/backups/restore", files={"file": ("x.db", b"hello world, not sqlite")})
    assert r.status_code == 422
    assert authed.get("/api/backups/../secret_key").status_code == 404
    assert authed.get("/api/backups/budget-20260101-000000-manual.db").status_code == 404


def test_daily_backups_are_rotated(authed, monkeypatch):
    _clear()
    monkeypatch.setattr(settings, "backup_keep_daily", 3)
    monkeypatch.setattr(settings, "backup_keep_monthly", 2)
    start = datetime(2026, 10, 25, 3, 0)
    for day in range(40):  # 25 Oct .. 3 Dec
        assert backup.ensure_daily(start + timedelta(days=day)) is not None
    assert backup.ensure_daily(start + timedelta(days=39, hours=5)) is None  # once a day
    days = [b.name[7:15] for b in backup.list_backups()]
    # the last 3 days, plus the newest of each of the last 2 months (Dec is among the days)
    assert days == ["20261203", "20261202", "20261201", "20261130"]


def test_ingress_prefix_and_trusted_client(monkeypatch, tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text('<head><base href="/" /></head>')
    monkeypatch.setattr(settings, "static_dir", tmp_path)
    with TestClient(create_app()) as c:
        page = c.get("/transactions", headers={"X-Ingress-Path": "/api/hassio_ingress/abc123"})
        assert '<base href="/api/hassio_ingress/abc123/" />' in page.text
        newer = c.get(
            "/",
            headers={"X-Forwarded-Prefix": "/api/hassio_ingress/new", "X-Ingress-Path": "/old"},
        )
        assert '<base href="/api/hassio_ingress/new/" />' in newer.text
        evil = c.get("/", headers={"X-Ingress-Path": '/x"><script>'})
        assert '<base href="/" />' in evil.text

    monkeypatch.setattr(settings, "trusted_client", "172.30.32.2")
    with TestClient(create_app()) as c:  # the test client connects as "testclient"
        assert c.get("/api/health").status_code == 403
    with TestClient(create_app(), client=("172.30.32.2", 50000)) as c:
        assert c.get("/api/health").status_code == 200
