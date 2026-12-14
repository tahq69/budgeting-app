"""debt payoff plan: which debt gets the extra with minimum payments

Revision ID: b3d9e2f7a184
Revises: afe6b14842ec
Create Date: 2026-12-14 21:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b3d9e2f7a184"
down_revision: str | Sequence[str] | None = "afe6b14842ec"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("households", schema=None) as batch_op:
        batch_op.add_column(sa.Column("payoff_extra_debt_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("households", schema=None) as batch_op:
        batch_op.drop_column("payoff_extra_debt_id")
