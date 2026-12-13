"""Mirror legs: the savings-account side of a transfer whose other account has no statement.

See app/services/savings.py.
"""

from sqlalchemy.orm import Session

from app.models import Transaction

MIRROR = "mirror"


def add_mirror_leg(db: Session, tx: Transaction, account_id: int) -> Transaction:
    """Put the other side of `tx` (already in a transfer) into `account_id`."""
    assert tx.transfer_id is not None
    if tx.id is None:
        db.flush()
    mirror = Transaction(
        household_id=tx.household_id,
        account_id=account_id,
        booked_on=tx.booked_on,
        occurred_at=tx.occurred_at,
        amount_cents=-tx.amount_cents,
        currency=tx.currency,
        counterparty=tx.counterparty,
        description=tx.description,
        transfer_id=tx.transfer_id,
        hint=MIRROR,
        external_id=f"mirror:{tx.id}",
        category_locked=True,
    )
    db.add(mirror)
    return mirror
