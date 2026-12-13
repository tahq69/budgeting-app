from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.i18n import tr
from app.importers import ParsedStatement, StatementError, parse_statement
from app.models import Account, ImportBatch, User
from app.schemas import ImportBatchOut, ImportPreview, ImportResultOut
from app.services.imports import existing_ids, import_statement, suggest_account, undo_import

router = APIRouter(prefix="/api/imports", tags=["imports"])

MAX_BYTES = 10 * 1024 * 1024


async def _read(file: UploadFile) -> tuple[bytes, ParsedStatement]:
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, tr("file_too_large"))
    try:
        return data, parse_statement(data)
    except StatementError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e)) from e


def _account(db: DbSession, user: User, account_id: int) -> Account:
    account = db.get(Account, account_id)
    if account is None or account.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("account_not_found"))
    return account


@router.post("/preview", response_model=ImportPreview)
async def preview(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File()],
    account_id: Annotated[int | None, Form()] = None,
) -> ImportPreview:
    """Read the file without saving: which bank, which period, how many rows are new."""
    _, statement = await _read(file)
    account = (
        _account(db, user, account_id)
        if account_id
        else suggest_account(db, user.household_id, statement)
    )
    period = statement.period
    rows_new = None
    if account is not None:
        rows_new = len(statement.rows) - len(existing_ids(db, account.id, statement))
    return ImportPreview(
        source=statement.source,
        institution=statement.institution,
        account_identifier=statement.account_identifier,
        period_start=period[0] if period else None,
        period_end=period[1] if period else None,
        rows=len(statement.rows),
        rows_new=rows_new,
        rows_ignored=statement.skipped_rows,
        opening_balance_cents=statement.opening_balance_cents,
        closing_balance_cents=statement.closing_balance_cents,
        suggested_account_id=account.id if account else None,
    )


@router.post("", response_model=ImportResultOut, status_code=status.HTTP_201_CREATED)
async def create_import(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File()],
    account_id: Annotated[int, Form()],
) -> ImportResultOut:
    data, statement = await _read(file)
    account = _account(db, user, account_id)
    result = import_statement(db, user, account, statement, file.filename or "statement.csv", data)
    db.commit()
    return ImportResultOut.model_validate(result, from_attributes=True)


@router.get("", response_model=list[ImportBatchOut])
def list_imports(user: CurrentUser, db: DbSession) -> list[ImportBatch]:
    return list(
        db.scalars(
            select(ImportBatch)
            .where(ImportBatch.household_id == user.household_id)
            .order_by(ImportBatch.id.desc())
        )
    )


@router.delete("/{batch_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_import(batch_id: int, user: CurrentUser, db: DbSession) -> None:
    """Undo an import: remove the transactions it added."""
    batch = db.get(ImportBatch, batch_id)
    if batch is None or batch.household_id != user.household_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("import_not_found"))
    undo_import(db, batch)
    db.commit()
