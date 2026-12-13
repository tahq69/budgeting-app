import hashlib
from dataclasses import dataclass, field

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.importers import ParsedStatement
from app.models import Account, Household, ImportBatch, Transaction, Transfer, User
from app.seed import ensure_defaults
from app.services.matching import (
    complete_one_sided_transfers,
    delete_orphan_transfers,
    link_debt_payments,
    match_transfers,
    unknown_loan_references,
)
from app.services.rules import apply_rules
from app.services.savings import drop_lonely_mirrors, link_existing_transfers


@dataclass
class ImportResult:
    batch_id: int
    rows_total: int
    rows_imported: int
    rows_duplicate: int
    rows_ignored: int
    categorized: int
    transfers_matched: int
    transfers_by_rule: int
    debt_payments_linked: int
    uncategorized: int
    opening_balance_set: bool
    statement_closing_cents: int | None
    account_balance_cents: int
    unknown_loans: list[str] = field(default_factory=list)


def suggest_account(db: Session, household_id: int, statement: ParsedStatement) -> Account | None:
    accounts = list(
        db.scalars(
            select(Account).where(
                Account.household_id == household_id, Account.is_archived.is_(False)
            )
        )
    )
    if statement.account_identifier:
        iban = statement.account_identifier.replace(" ", "").lower()
        for a in accounts:
            if a.identifier and a.identifier.replace(" ", "").lower() == iban:
                return a
    same_bank = [
        a
        for a in accounts
        if statement.institution.lower() in f"{a.institution or ''} {a.name}".lower()
    ]
    return same_bank[0] if len(same_bank) == 1 else None


def existing_ids(db: Session, account_id: int, statement: ParsedStatement) -> set[str]:
    ids = [r.external_id for r in statement.rows]
    found: set[str] = set()
    for i in range(0, len(ids), 500):
        found.update(
            db.scalars(
                select(Transaction.external_id).where(
                    Transaction.account_id == account_id,
                    Transaction.external_id.in_(ids[i : i + 500]),
                )
            )
        )
    return found


def account_balance(db: Session, account: Account) -> int:
    moved = db.scalar(
        select(func.sum(Transaction.amount_cents - Transaction.fee_cents)).where(
            Transaction.account_id == account.id
        )
    )
    return account.opening_balance_cents + (moved or 0)


def import_statement(
    db: Session,
    user: User,
    account: Account,
    statement: ParsedStatement,
    filename: str,
    data: bytes,
) -> ImportResult:
    household = db.get(Household, user.household_id)
    ensure_defaults(db, household)

    had_transactions = bool(
        db.scalar(select(func.count(Transaction.id)).where(Transaction.account_id == account.id))
    )
    if statement.account_identifier and not account.identifier:
        account.identifier = statement.account_identifier

    seen = existing_ids(db, account.id, statement)
    batch = ImportBatch(
        household_id=user.household_id,
        account_id=account.id,
        source=statement.source,
        filename=filename[:255],
        file_sha256=hashlib.sha256(data).hexdigest(),
        rows_total=len(statement.rows) + statement.skipped_rows,
        imported_by_user_id=user.id,
    )
    db.add(batch)
    db.flush()

    new: list[Transaction] = []
    for row in statement.rows:
        if row.external_id in seen:
            continue
        seen.add(row.external_id)
        tx = Transaction(
            household_id=user.household_id,
            account_id=account.id,
            booked_on=row.booked_on,
            occurred_at=row.occurred_at,
            amount_cents=row.amount_cents,
            fee_cents=row.fee_cents,
            currency=row.currency,
            counterparty=row.counterparty,
            description=row.description,
            hint=row.hint,
            reference=row.reference,
            import_batch_id=batch.id,
            external_id=row.external_id,
            raw=row.raw_json,
        )
        db.add(tx)
        new.append(tx)
    db.flush()

    opening_set = False
    if not had_transactions and new and statement.opening_balance_cents is not None:
        account.opening_balance_cents = statement.opening_balance_cents
        opening_set = True

    debts_linked = link_debt_payments(db, user.household_id)
    matched = match_transfers(db, user.household_id)
    rule_stats = apply_rules(db, user.household_id, new)
    matched += complete_one_sided_transfers(db, user.household_id)

    batch.rows_imported = len(new)
    batch.rows_skipped = batch.rows_total - len(new)
    db.flush()

    uncategorized = sum(
        1 for tx in new if not tx.category_id and not tx.transfer_id and tx.hint != "loan_principal"
    )
    return ImportResult(
        batch_id=batch.id,
        rows_total=batch.rows_total,
        rows_imported=len(new),
        rows_duplicate=len(statement.rows) - len(new),
        rows_ignored=statement.skipped_rows,
        categorized=rule_stats["categorized"],
        transfers_matched=matched,
        transfers_by_rule=rule_stats["transfers"],
        debt_payments_linked=debts_linked,
        uncategorized=uncategorized,
        opening_balance_set=opening_set,
        statement_closing_cents=statement.closing_balance_cents,
        account_balance_cents=account_balance(db, account),
        unknown_loans=unknown_loan_references(db, user.household_id),
    )


def undo_import(db: Session, batch: ImportBatch) -> int:
    count = db.execute(delete(Transaction).where(Transaction.import_batch_id == batch.id)).rowcount
    drop_lonely_mirrors(db, batch.household_id)
    delete_orphan_transfers(db, batch.household_id)
    # A payment whose real other side was just removed gets its rule's mirror leg back.
    link_existing_transfers(db, batch.household_id)
    # A transfer that lost one leg is no longer a valid pair: release the other leg.
    for transfer in db.scalars(select(Transfer).where(Transfer.household_id == batch.household_id)):
        legs = list(db.scalars(select(Transaction).where(Transaction.transfer_id == transfer.id)))
        if len(legs) == 1 and transfer.matched_by == "auto":
            legs[0].transfer_id = None
            db.delete(transfer)
    db.delete(batch)
    db.flush()
    return count
