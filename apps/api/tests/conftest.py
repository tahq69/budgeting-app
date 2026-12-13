import os
import tempfile

import pytest

# Point the app at a throwaway database before it is imported.
os.environ.setdefault("BUDGET_DATA_DIR", tempfile.mkdtemp(prefix="budget-test-"))
os.environ["BUDGET_BACKUP_SCHEDULE"] = "false"  # tests take their backups explicitly

from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with TestClient(create_app()) as c:
        yield c


@pytest.fixture()
def authed(client):
    r = client.post(
        "/api/auth/setup",
        json={
            "household_name": "Семья",
            "username": "igo",
            "display_name": "Igo",
            "password": "secret123",
        },
    )
    assert r.status_code == 201
    return client
