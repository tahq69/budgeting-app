"""Database backups: consistent SQLite snapshots in <data_dir>/backups.

A snapshot uses SQLite's online backup API, so it is safe while the app is running. Files are
named `budget-YYYYMMDD-HHMMSS-<reason>.db`; reasons: `auto` (the daily one), `manual` (from
Settings), `ha` (taken right before a Home Assistant backup), `pre-restore` (the database as it
was before a restore). Daily snapshots are thinned to the last N days plus one per month for M
months; the others keep their last few.
"""

import os
import re
import shutil
import sqlite3
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.config import settings
from app.db import engine

NAME = re.compile(r"^budget-(\d{8})-(\d{6})-([a-z-]+)\.db$")
KEEP_OTHER = 5  # per reason, for manual / ha / pre-restore
ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"


class BackupError(ValueError):
    """Shown to the user."""


@dataclass
class BackupInfo:
    name: str
    created_at: datetime
    reason: str
    size_bytes: int


def _info(path: Path) -> BackupInfo | None:
    m = NAME.match(path.name)
    if not m:
        return None
    created = datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S")
    return BackupInfo(path.name, created, m.group(3), path.stat().st_size)


def list_backups() -> list[BackupInfo]:
    folder = settings.backup_dir
    if not folder.exists():
        return []
    found = [i for p in folder.iterdir() if p.is_file() and (i := _info(p))]
    return sorted(found, key=lambda i: i.name, reverse=True)


def backup_path(name: str) -> Path:
    if not NAME.match(name):
        raise BackupError("bad name")
    path = settings.backup_dir / name
    if not path.is_file():
        raise FileNotFoundError(name)
    return path


def _db_file() -> Path:
    path = settings.db_path
    if path is None:
        raise BackupError("only SQLite databases can be backed up")
    return path


def create_backup(reason: str = "manual", now: datetime | None = None) -> BackupInfo:
    now = now or datetime.now()
    folder = settings.backup_dir
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"budget-{now:%Y%m%d-%H%M%S}-{reason}.db"
    tmp = target.with_suffix(".tmp")
    src = sqlite3.connect(_db_file())
    dst = sqlite3.connect(tmp)
    try:
        src.backup(dst)
        dst.execute("PRAGMA journal_mode=DELETE")  # one self-contained file
    finally:
        dst.close()
        src.close()
    os.replace(tmp, target)
    rotate()
    return _info(target)  # type: ignore[return-value]


def checkpoint() -> None:
    """Fold the write-ahead log into budget.db, so a plain file copy of it is complete."""
    con = sqlite3.connect(_db_file())
    try:
        con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    finally:
        con.close()


def rotate() -> list[str]:
    """Delete old snapshots; returns the deleted names."""
    keep: set[str] = set()
    days: set[str] = set()
    months: set[str] = set()
    per_reason: dict[str, int] = {}
    for b in list_backups():  # newest first
        if b.reason == "auto":
            day, month = b.created_at.strftime("%Y%m%d"), b.created_at.strftime("%Y%m")
            if day not in days and len(days) < settings.backup_keep_daily:
                days.add(day)
                keep.add(b.name)
            if month not in months and len(months) < settings.backup_keep_monthly:
                months.add(month)
                keep.add(b.name)
        else:
            per_reason[b.reason] = per_reason.get(b.reason, 0) + 1
            if per_reason[b.reason] <= KEEP_OTHER:
                keep.add(b.name)
    deleted = []
    for b in list_backups():
        if b.name not in keep:
            (settings.backup_dir / b.name).unlink(missing_ok=True)
            deleted.append(b.name)
    return deleted


def ensure_daily(now: datetime | None = None) -> BackupInfo | None:
    """Take today's automatic snapshot if there is none yet."""
    now = now or datetime.now()
    today = now.strftime("%Y%m%d")
    if any(b.reason == "auto" and b.name[7:15] == today for b in list_backups()):
        return None
    if not _db_file().exists():
        return None
    return create_backup("auto", now)


def _check(path: Path) -> None:
    with path.open("rb") as f:
        if f.read(16) != b"SQLite format 3\x00":
            raise BackupError("not_a_backup")
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        con.execute("PRAGMA integrity_check").fetchone()
    except sqlite3.DatabaseError as e:
        raise BackupError("not_a_backup") from e
    finally:
        con.close()
    if not {"alembic_version", "households", "users", "transactions"} <= tables:
        raise BackupError("not_a_backup")


def restore(source: Path) -> BackupInfo:
    """Replace the database with `source` (a snapshot or an uploaded budget.db).

    The current database is saved first as a `pre-restore` snapshot. Older snapshots are
    migrated to the current schema afterwards.
    """
    _check(source)
    saved = create_backup("pre-restore")
    db = _db_file()
    staged = db.with_suffix(".restore")
    shutil.copyfile(source, staged)
    engine.dispose()
    for suffix in ("-wal", "-shm"):
        Path(f"{db}{suffix}").unlink(missing_ok=True)
    os.replace(staged, db)
    engine.dispose()
    config = Config(str(ALEMBIC_INI))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    return saved
