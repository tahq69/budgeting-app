import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.services import backup

router = APIRouter(prefix="/api/backups", tags=["backups"])


class BackupOut(BaseModel):
    name: str
    created_at: datetime
    reason: str
    size_bytes: int


class RestoreResult(BaseModel):
    restored: bool
    saved_as: str  # the snapshot of the database as it was before


def _path(name: str) -> Path:
    try:
        return backup.backup_path(name)
    except (backup.BackupError, FileNotFoundError) as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("backup_not_found")) from e


@router.get("", response_model=list[BackupOut])
def list_backups(user: CurrentUser) -> list[backup.BackupInfo]:
    return backup.list_backups()


@router.post("", response_model=BackupOut, status_code=status.HTTP_201_CREATED)
def create_backup(user: CurrentUser) -> backup.BackupInfo:
    return backup.create_backup("manual")


@router.get("/{name}")
def download_backup(name: str, user: CurrentUser) -> FileResponse:
    return FileResponse(_path(name), media_type="application/vnd.sqlite3", filename=name)


async def _restore(path: Path) -> RestoreResult:
    try:
        saved = await run_in_threadpool(backup.restore, path)
    except backup.BackupError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, tr("backup_invalid")) from e
    return RestoreResult(restored=True, saved_as=saved.name)


@router.post("/{name}/restore", response_model=RestoreResult)
async def restore_backup(name: str, user: CurrentUser, db: DbSession) -> RestoreResult:
    db.close()  # let go of the database file before it is replaced
    path = _path(name)
    with tempfile.TemporaryDirectory() as tmp:  # the snapshot itself may be rotated away
        copy = Path(tmp) / "restore.db"
        shutil.copyfile(path, copy)
        return await _restore(copy)


@router.post("/restore", response_model=RestoreResult)
async def restore_upload(
    user: CurrentUser, db: DbSession, file: Annotated[UploadFile, File()]
) -> RestoreResult:
    db.close()  # let go of the database file before it is replaced
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "upload.db"
        with path.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        return await _restore(path)
