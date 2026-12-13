"""repayment schedule per debt

Revision ID: e1f3a7c9b402
Revises: d4b8f1a6c205
Create Date: 2026-12-13 15:10:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e1f3a7c9b402"
down_revision: str | Sequence[str] | None = "d4b8f1a6c205"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "debt_schedule",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("debt_id", sa.Integer(), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("opening_balance_cents", sa.Integer(), nullable=False),
        sa.Column("principal_cents", sa.Integer(), nullable=False),
        sa.Column("interest_cents", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["debt_id"], ["debts.id"], name="fk_debt_schedule_debt_id_debts", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_debt_schedule"),
    )
    op.create_index("ix_debt_schedule_debt_id", "debt_schedule", ["debt_id"])


def downgrade() -> None:
    op.drop_index("ix_debt_schedule_debt_id", table_name="debt_schedule")
    op.drop_table("debt_schedule")
