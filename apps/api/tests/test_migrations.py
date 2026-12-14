import os
import subprocess
import sys
from pathlib import Path


def test_migrations_apply_cleanly(tmp_path):
    env = {"BUDGET_DATA_DIR": str(tmp_path), "PATH": ""}
    if "SYSTEMROOT" in os.environ:  # Windows can't load winsock (asyncio) without it
        env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]
    root = Path(__file__).resolve().parents[1]
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=root,
        env=env,
        check=True,
        capture_output=True,
    )
    assert (tmp_path / "budget.db").exists()
